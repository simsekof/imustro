/**
 * Medya: Cloudflare R2'ye doğrudan yükleme, tarayıcıda resim küçültme,
 * YouTube/Vimeo bağlantısını güvenli gömme adresine çevirme.
 *
 * Dosya sunucumuzdan geçmez: `media` fonksiyonu kısa ömürlü bir yükleme
 * adresi imzalar, tarayıcı dosyayı oraya koyar. Okuma adresinin kökü de
 * aynı fonksiyondan gelir (cihazlarda ortam ayarı gerekmez).
 */
import { VIDEO_EMBED_PATTERN } from '@imustro/shared';
import { supabase } from './supabase';

export type MediaKind = 'image' | 'video' | 'audio';

export interface MediaAsset {
  id: string;
  kind: MediaKind;
  key: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  duration_sec: number | null;
  name: string;
  alt: string;
  status: 'pending' | 'ready';
  created_at: string;
}

export const MEDIA_COLUMNS =
  'id, kind, key, mime, bytes, width, height, duration_sec, name, alt, status, created_at';

interface Config {
  enabled: boolean;
  baseUrl: string | null;
}
let config: Promise<Config> | null = null;

/** Okuma adresinin kökü ve depolamanın bağlı olup olmadığı (oturum boyunca önbellekte). */
export function mediaConfig(): Promise<Config> {
  config ??= supabase.functions
    .invoke('media', { body: { action: 'config' } })
    .then(({ data, error }) =>
      error || !data ? { enabled: false, baseUrl: null } : (data as Config),
    )
    .catch(() => ({ enabled: false, baseUrl: null }));
  return config;
}

export const mediaUrl = (baseUrl: string | null, key: string | undefined): string | null =>
  baseUrl && key ? `${baseUrl}/${key}` : null;

export function kindOf(file: File): MediaKind | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}

export const ACCEPT: Record<MediaKind, string> = {
  image: 'image/jpeg,image/png,image/webp',
  video: 'video/mp4',
  audio: 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac',
};

export function fmtBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} MB`;
}

/** En uzun kenar ve kalite: telefonda net, dosya küçük. */
export const IMAGE_MAX_EDGE = 1600;
const IMAGE_QUALITY = 0.82;

/** Yeni boyut: oran korunur, büyütülmez. */
export function fitWithin(w: number, h: number, max = IMAGE_MAX_EDGE): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Resmi tarayıcıda küçültüp WebP'ye çevirir (depolama ve indirme maliyeti düşer). */
export async function compressImage(
  file: File,
): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const { w, h } = fitWithin(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) =>
    canvas.toBlob(res, 'image/webp', IMAGE_QUALITY),
  );
  // WebP desteklemeyen eski tarayıcıda (ya da küçültme büyüttüyse) aslı kalır.
  if (blob?.type !== 'image/webp' || blob.size >= file.size) {
    return { blob: file, width: w, height: h };
  }
  return { blob, width: w, height: h };
}

/** Video/ses süresi (saniye); okunamazsa null. */
export function probeDuration(file: Blob, kind: 'video' | 'audio'): Promise<number | null> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    const url = URL.createObjectURL(file);
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () =>
      done(Number.isFinite(el.duration) && el.duration > 0 ? Math.ceil(el.duration) : null);
    el.onerror = () => done(null);
    el.src = url;
  });
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('media', { body });
  if (error) {
    // Fonksiyonun Türkçe hata metni yanıt gövdesinde.
    const ctx = (error as { context?: Response }).context;
    const text = ctx
      ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error
      : null;
    throw new Error(text ?? error.message);
  }
  return data as T;
}

/**
 * Dosyayı yükler: (resimse küçültür) → yetki/kota → R2'ye PUT (ilerleme) → doğrulama.
 * Dönen anahtar bloğa yazılır.
 */
export async function uploadMedia(
  workspaceId: string,
  file: File,
  onProgress: (pct: number) => void,
): Promise<{ id: string; key: string }> {
  const kind = kindOf(file);
  if (!kind) throw new Error('Yalnız resim, video (MP4) ya da ses dosyası yüklenebilir.');
  let blob: Blob = file;
  let width: number | null = null;
  let height: number | null = null;
  let durationSec: number | null = null;
  if (kind === 'image') {
    const c = await compressImage(file);
    blob = c.blob;
    width = c.width;
    height = c.height;
  } else {
    durationSec = await probeDuration(file, kind);
  }
  const mime = blob.type || file.type;
  const { id, key, uploadUrl } = await call<{ id: string; key: string; uploadUrl: string }>({
    action: 'begin',
    workspaceId,
    kind,
    mime,
    bytes: blob.size,
    name: file.name,
    width,
    height,
    durationSec,
  });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Yükleme hatası (${xhr.status})`));
    xhr.onerror = () => reject(new Error('Bağlantı koptu; tekrar deneyin.'));
    xhr.send(blob);
  });
  await call<{ ok: true }>({ action: 'finish', id });
  return { id, key };
}

export async function deleteMedia(id: string): Promise<void> {
  await call<{ ok: boolean }>({ action: 'delete', id });
}

/**
 * YouTube/Vimeo bağlantısından gömme adresi. YouTube için çerezsiz alan adı
 * (danışan takibi azalır). Tanınmayan bağlantıda null.
 */
export function embedSrc(url: string): string | null {
  if (!VIDEO_EMBED_PATTERN.test(url)) return null;
  const u = new URL(url);
  const host = u.hostname.replace(/^(www|m)\./, '');
  if (host === 'youtu.be') return yt(u.pathname.slice(1));
  if (host === 'youtube.com') {
    if (u.pathname === '/watch') return yt(u.searchParams.get('v') ?? '');
    const m = /^\/(embed|shorts)\/([^/]+)/.exec(u.pathname);
    return m ? yt(m[2] ?? '') : null;
  }
  const v = /(\d{5,})/.exec(u.pathname);
  return v ? `https://player.vimeo.com/video/${v[1]}?dnt=1` : null;
}
const yt = (id: string) =>
  /^[A-Za-z0-9_-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
