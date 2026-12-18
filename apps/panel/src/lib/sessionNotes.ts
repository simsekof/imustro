import { useCallback, useEffect, useRef, useState } from 'react';
import { needsSave } from './noteLogic';
import { supabase } from './supabase';

export const NOTE_BUCKET = 'session-notes';
export const NOTE_COLUMNS =
  'id, appointment_id, client_id, body, updated_at, appointment:appointments(starts_at, duration_min, status), audios:session_note_audio(id, path, seconds, created_at)';

export interface NoteAudio {
  id: string;
  path: string;
  seconds: number;
  created_at: string;
}

export interface NoteRow {
  id: string;
  appointment_id: string;
  client_id: string;
  body: string;
  updated_at: string;
  appointment: { starts_at: string; duration_min: number; status: string } | null;
  audios: NoteAudio[];
}

/**
 * Bir randevunun notu, ekranlar arasında (görüşme → görüşme bitti) yaşayan taslak.
 * Bellekte durur; tarayıcıya (localStorage) yazılmaz: ortak bilgisayar olabilir.
 */
export interface NoteDraft {
  appointmentId: string;
  text: string;
  saved: string | null;
  id: string | null;
  audios: NoteAudio[];
  loaded: boolean;
  pending: Promise<string | null> | null;
}

export function newDraft(appointmentId: string): NoteDraft {
  return {
    appointmentId,
    text: '',
    saved: null,
    id: null,
    audios: [],
    loaded: false,
    pending: null,
  };
}

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

async function saveDraft(d: NoteDraft, force = false): Promise<string | null> {
  while (d.pending) await d.pending.catch(() => null);
  if (!force && !needsSave(d.text, d.saved)) return d.id;
  const body = d.text;
  d.pending = (async () => {
    const { data, error } = await supabase.rpc('save_session_note', {
      p_appointment_id: d.appointmentId,
      p_body: body,
    });
    if (error) throw error;
    d.saved = body;
    d.id = data as string;
    return d.id;
  })();
  try {
    return await d.pending;
  } finally {
    d.pending = null;
  }
}

/**
 * Yazılı not: yazmayı bırakınca (2 sn) ve ekrandan çıkınca BİR kez kaydeder;
 * metin değişmediyse istek göndermez. Durum: Kaydediliyor / Kaydedildi / Kaydedilemedi.
 */
export function useSessionNote(draft: NoteDraft) {
  const [text, setTextState] = useState(draft.text);
  const [state, setState] = useState<SaveState>(draft.saved !== null ? 'saved' : 'idle');
  const [loaded, setLoaded] = useState(draft.loaded);
  const [, bump] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (draft.loaded) return;
    let alive = true;
    void supabase
      .from('session_notes')
      .select('id, body, audios:session_note_audio(id, path, seconds, created_at)')
      .eq('appointment_id', draft.appointmentId)
      .maybeSingle()
      .then(({ data }) => {
        const n = data as { id: string; body: string; audios: NoteAudio[] } | null;
        // Yükleme sürerken yazılmış metin ezilmez.
        if (n) {
          draft.id = n.id;
          draft.saved = n.body;
          draft.audios = [...(n.audios ?? [])].sort((a, b) =>
            a.created_at.localeCompare(b.created_at),
          );
          if (!draft.text) draft.text = n.body;
        }
        draft.loaded = true;
        if (!alive) return;
        setTextState(draft.text);
        setLoaded(true);
        setState(needsSave(draft.text, draft.saved) ? 'dirty' : n ? 'saved' : 'idle');
      });
    return () => {
      alive = false;
    };
  }, [draft]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!needsSave(draft.text, draft.saved)) return draft.id;
    setState('saving');
    try {
      const id = await saveDraft(draft);
      setState(needsSave(draft.text, draft.saved) ? 'dirty' : 'saved');
      return id;
    } catch {
      setState('error');
      return null;
    }
  }, [draft]);

  const setText = useCallback(
    (v: string) => {
      draft.text = v;
      setTextState(v);
      setState(needsSave(v, draft.saved) ? 'dirty' : 'saved');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 2000);
    },
    [draft, flush],
  );

  // Ekrandan çıkarken ve sekme kapanırken son hâli bir kez kaydet.
  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      void flush();
    };
  }, [flush]);

  /** Sesli not için not kimliği gerekir: yoksa (boş metinle de olsa) oluşturur. */
  const ensureId = useCallback(async () => {
    if (draft.id) return draft.id;
    try {
      return await saveDraft(draft, true);
    } catch {
      setState('error');
      return null;
    }
  }, [draft]);

  return {
    text,
    setText,
    state,
    loaded,
    flush,
    ensureId,
    refresh: () => bump((x) => x + 1),
  };
}

/** Sesi depoya yükler ve nota ekler. Kayıt reddedilirse dosya geri silinir. */
export async function addAudio(
  noteId: string,
  path: string,
  blob: Blob,
  contentType: string,
  seconds: number,
): Promise<NoteAudio> {
  const up = await supabase.storage
    .from(NOTE_BUCKET)
    .upload(path, blob, { contentType, upsert: false });
  if (up.error) throw up.error;
  const secs = Math.max(1, Math.round(seconds));
  const { data, error } = await supabase.rpc('add_session_note_audio', {
    p_note_id: noteId,
    p_path: path,
    p_seconds: secs,
  });
  if (error) {
    await supabase.storage.from(NOTE_BUCKET).remove([path]);
    throw error;
  }
  return { id: data as string, path, seconds: secs, created_at: new Date().toISOString() };
}

/** Tek sesli notu siler: önce dosya (depo kuralı not hâlâ varken izin verir), sonra kayıt. */
export async function removeAudio(a: { id: string; path: string }): Promise<void> {
  await supabase.storage.from(NOTE_BUCKET).remove([a.path]);
  const { error } = await supabase.rpc('delete_session_note_audio', { p_audio_id: a.id });
  if (error) throw error;
}

/** Notu ve bütün seslerini siler. */
export async function deleteNote(n: { id: string; audios: { path: string }[] }): Promise<void> {
  if (n.audios.length) await supabase.storage.from(NOTE_BUCKET).remove(n.audios.map((a) => a.path));
  const { error } = await supabase.rpc('delete_session_note', { p_note_id: n.id });
  if (error) throw error;
}

/** Ses yalnız çalınacağı zaman indirilir: kısa ömürlü imzalı adres. */
export async function audioUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(NOTE_BUCKET).createSignedUrl(path, 600);
  if (error || !data) throw error ?? new Error('Ses açılamadı.');
  return data.signedUrl;
}

/** Verilen randevuların notları, tek sorguda (kimlik yoksa sorgu yok). */
export async function loadNotesFor(ids: readonly string[]): Promise<Map<string, NoteRow>> {
  if (!ids.length) return new Map();
  const { data } = await supabase
    .from('session_notes')
    .select(NOTE_COLUMNS)
    .in('appointment_id', [...ids]);
  return new Map(((data ?? []) as unknown as NoteRow[]).map((n) => [n.appointment_id, n]));
}

/** Notu olan randevular: metin indirilmez, sunucu yalnız kimlik döndürür (has_content). */
export async function loadNotedIds(ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data } = await supabase
    .from('session_notes')
    .select('appointment_id')
    .in('appointment_id', [...ids])
    .eq('has_content', true);
  return new Set(((data ?? []) as { appointment_id: string }[]).map((n) => n.appointment_id));
}

/**
 * Liste ekranları için: görünen randevuların notları. Her yeni dilimde yalnız henüz
 * yüklenmemiş kimlikler tek sorguda çekilir ("Daha eski görüşmeler" tümünü yeniden çekmez).
 * `has(id)` false iken kart gösterilmemeli (yoksa kart notunu kendisi tek tek yükler).
 */
export function useNotesFor(ids: readonly string[]): {
  notes: Map<string, NoteRow>;
  has: (id: string) => boolean;
} {
  const key = ids.join(',');
  const [state, setState] = useState({
    loaded: new Set<string>(),
    notes: new Map<string, NoteRow>(),
  });
  const loadedRef = useRef(state.loaded);
  loadedRef.current = state.loaded;
  useEffect(() => {
    const missing = key ? key.split(',').filter((id) => !loadedRef.current.has(id)) : [];
    if (!missing.length) return;
    let live = true;
    void loadNotesFor(missing).then((got) => {
      if (!live) return;
      setState((s) => ({
        loaded: new Set([...s.loaded, ...missing]),
        notes: new Map([...s.notes, ...got]),
      }));
    });
    return () => {
      live = false;
    };
  }, [key]);
  return { notes: state.notes, has: (id) => state.loaded.has(id) };
}

/** Önceki notun yalnız varlığı ve tarihi (gövde yok): kapalı satırı çizmek için. */
export interface PrevNoteRef {
  id: string;
  appointment: { starts_at: string };
}

/**
 * Bu danışanla, verilen andan ÖNCEKİ randevulara ait, içi dolu en son kendi notum.
 * İptal edilen randevunun notu da sayılır; içinde bulunulan ve gelecekteki sayılmaz.
 * Sunucu yalnız notu yazan uzmana açar (yönetici görmez).
 */
export async function loadPrevNoteRef(
  clientId: string,
  beforeIso: string,
): Promise<PrevNoteRef | null> {
  const { data } = await supabase
    .from('session_notes')
    .select('id, appointment:appointments!inner(starts_at)')
    .eq('client_id', clientId)
    .eq('has_content', true)
    .lt('appointment.starts_at', beforeIso)
    .order('appointment(starts_at)', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as unknown as PrevNoteRef | null) ?? null;
}

// Açılan notlar oturum boyunca bellekte (tarayıcıya yazılmaz).
const opened = new Map<string, NoteRow>();

/** Notun gövdesi ve sesleri: yalnız açılınca, bir kez. */
export async function loadNoteBody(id: string): Promise<NoteRow | null> {
  const hit = opened.get(id);
  if (hit) return hit;
  const { data } = await supabase
    .from('session_notes')
    .select(NOTE_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  const n = (data as unknown as NoteRow | null) ?? null;
  if (n) opened.set(id, n);
  return n;
}
