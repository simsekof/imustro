import { useCallback, useEffect, useRef, useState } from 'react';
import { needsSave } from './noteLogic';
import { supabase } from './supabase';

export const NOTE_BUCKET = 'session-notes';
export const NOTE_COLUMNS =
  'id, appointment_id, client_id, body, audio_path, audio_seconds, updated_at, appointment:appointments(starts_at, duration_min, status)';

export interface NoteRow {
  id: string;
  appointment_id: string;
  client_id: string;
  body: string;
  audio_path: string | null;
  audio_seconds: number | null;
  updated_at: string;
  appointment: { starts_at: string; duration_min: number; status: string } | null;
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
  audioPath: string | null;
  audioSeconds: number | null;
  loaded: boolean;
  pending: Promise<string | null> | null;
}

export function newDraft(appointmentId: string): NoteDraft {
  return {
    appointmentId,
    text: '',
    saved: null,
    id: null,
    audioPath: null,
    audioSeconds: null,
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
      .select('id, body, audio_path, audio_seconds')
      .eq('appointment_id', draft.appointmentId)
      .maybeSingle()
      .then(({ data }) => {
        const n = data as {
          id: string;
          body: string;
          audio_path: string | null;
          audio_seconds: number | null;
        } | null;
        // Yükleme sürerken yazılmış metin ezilmez.
        if (n) {
          draft.id = n.id;
          draft.saved = n.body;
          draft.audioPath = n.audio_path;
          draft.audioSeconds = n.audio_seconds;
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

/** Sesi depoya yükler, notu bağlar, eski dosyayı siler. */
export async function attachAudio(
  noteId: string,
  path: string,
  blob: Blob,
  contentType: string,
  seconds: number,
): Promise<void> {
  const up = await supabase.storage
    .from(NOTE_BUCKET)
    .upload(path, blob, { contentType, upsert: false });
  if (up.error) throw up.error;
  const { data, error } = await supabase.rpc('set_session_note_audio', {
    p_note_id: noteId,
    p_path: path,
    p_seconds: Math.max(1, Math.round(seconds)),
  });
  if (error) {
    await supabase.storage.from(NOTE_BUCKET).remove([path]);
    throw error;
  }
  const old = data as string | null;
  if (old) await supabase.storage.from(NOTE_BUCKET).remove([old]);
}

/** Sesli notu kaldırır: önce dosya (depo kuralı not hâlâ varken izin verir), sonra bağ. */
export async function removeAudio(noteId: string, path: string): Promise<void> {
  await supabase.storage.from(NOTE_BUCKET).remove([path]);
  const { error } = await supabase.rpc('set_session_note_audio', {
    p_note_id: noteId,
    p_path: null,
    p_seconds: null,
  });
  if (error) throw error;
}

/** Notu ve varsa sesini siler. */
export async function deleteNote(n: { id: string; audio_path: string | null }): Promise<void> {
  if (n.audio_path) await supabase.storage.from(NOTE_BUCKET).remove([n.audio_path]);
  const { error } = await supabase.rpc('delete_session_note', { p_note_id: n.id });
  if (error) throw error;
}

/** Ses yalnız çalınacağı zaman indirilir: kısa ömürlü imzalı adres. */
export async function audioUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(NOTE_BUCKET).createSignedUrl(path, 600);
  if (error || !data) throw error ?? new Error('Ses açılamadı.');
  return data.signedUrl;
}
