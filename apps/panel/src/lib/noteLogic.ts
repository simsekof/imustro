/** Görüşme notları: saf yardımcılar (testlenebilir; Supabase'e dokunmaz). */

/** Tarayıcının kaydedebildiği ilk ses biçimi. Safari webm desteklemezse mp4. */
export function pickAudioMime(isSupported: (t: string) => boolean): string | null {
  const order = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return order.find((t) => isSupported(t)) ?? null;
}

/** Depoya yazılacak içerik türü (parametresiz) ve dosya uzantısı. */
export function audioFileType(mime: string): { contentType: string; ext: string } {
  const base = mime.split(';')[0] ?? 'audio/webm';
  const ext = base === 'audio/mp4' ? 'm4a' : base === 'audio/ogg' ? 'ogg' : 'webm';
  return { contentType: base, ext };
}

/** Dosya yolu: <uzman>/<not>/<zaman>.<uzantı> (depo kuralı bu öneke bakar). */
export function audioPath(expertId: string, noteId: string, ext: string, now = Date.now()): string {
  return `${expertId}/${noteId}/${now}.${ext}`;
}

/** Kaydetmek gerekir mi? Metin son kaydedilenle aynıysa istek gönderilmez. */
export function needsSave(text: string, saved: string | null): boolean {
  return text !== (saved ?? '');
}

/** 83 → "1:23" */
export function fmtSeconds(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/** Notu yüklenecek randevular: yalnız kendi, iptal edilmemiş görüşmeler (başka uzmanınki için sorgu yok). */
export function noteTargetIds(
  appts: readonly { id: string; expert_id: string; status: string }[],
  me: string | null | undefined,
): string[] {
  if (!me) return [];
  return appts.filter((a) => a.expert_id === me && a.status !== 'cancelled').map((a) => a.id);
}
