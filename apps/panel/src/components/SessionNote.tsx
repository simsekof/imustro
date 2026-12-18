import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioFileType, audioPath, fmtSeconds, pickAudioMime } from '../lib/noteLogic';
import {
  addAudio,
  audioUrl,
  deleteNote,
  loadNoteBody,
  loadPrevNoteRef,
  NOTE_COLUMNS,
  type NoteAudio,
  type NoteDraft,
  type NoteRow,
  newDraft,
  type PrevNoteRef,
  removeAudio,
  type SaveState,
  useSessionNote,
} from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';
import { Icon } from './ui';

const STATE_TEXT: Record<SaveState, string> = {
  idle: '',
  dirty: 'Yazılıyor…',
  saving: 'Kaydediliyor…',
  saved: '✓ Kaydedildi',
  error: 'Kaydedilemedi',
};

/** Yazılı not kutusu: yazmayı bırakınca kendiliğinden kaydeder. */
export function NoteBox({
  note,
  title = 'Görüşme notu',
  grow = false,
  autoFocus = false,
}: {
  note: ReturnType<typeof useSessionNote>;
  title?: string;
  grow?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div className={`card note-box${grow ? ' note-grow' : ''}`}>
      <div className="note-head">
        <b>{title}</b>
        <span className={`note-state ${note.state}`} aria-live="polite">
          {note.state === 'error' ? (
            <button type="button" className="link" onClick={() => void note.flush()}>
              Kaydedilemedi, yeniden dene
            </button>
          ) : (
            STATE_TEXT[note.state]
          )}
        </span>
      </div>
      <textarea
        aria-label={title}
        value={note.text}
        disabled={!note.loaded}
        maxLength={20000}
        // biome-ignore lint/a11y/noAutofocus: not ekranı açıkça not yazmak için açılır
        autoFocus={autoFocus}
        placeholder={note.loaded ? 'Not almaya başla…' : 'Yükleniyor…'}
        onChange={(e) => note.setText(e.target.value)}
        onBlur={() => void note.flush()}
      />
    </div>
  );
}

/**
 * Sesli notlar: görüşme başına birden çok (sınır ayarda). Yalnız düğmeyle mikrofon açılır,
 * süre sınırında durur, bitince mikrofon kapanır.
 */
export function VoiceNote({
  workspaceId,
  me,
  draft,
  ensureId,
}: {
  workspaceId: string;
  me: string;
  draft: NoteDraft;
  ensureId: () => Promise<string | null>;
}) {
  const enabled = useSetting('sessions.voice_notes_enabled', { workspaceId });
  const maxMin = useSetting('sessions.voice_note_max_minutes', { workspaceId }) ?? 5;
  const kbps = useSetting('sessions.voice_note_kbps', { workspaceId }) ?? 32;
  const maxCount = useSetting('sessions.voice_notes_per_session', { workspaceId }) ?? 5;
  const [phase, setPhase] = useState<'idle' | 'rec' | 'saving'>('idle');
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audios, setAudios] = useState<NoteAudio[]>(draft.audios);
  const [confirm, setConfirm] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  // Not taslağı sonradan yüklenirse mevcut sesleri göster.
  useEffect(() => {
    if (draft.loaded) setAudios(draft.audios);
  }, [draft.loaded, draft.audios]);

  // Kayıt sürerken sayfadan çıkılırsa uyar; ekran kapanırsa mikrofonu bırak.
  useEffect(() => {
    if (phase !== 'rec') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);
  useEffect(
    () => () => {
      if (tick.current) clearInterval(tick.current);
      if (rec.current && rec.current.state !== 'inactive') {
        rec.current.onstop = null;
        rec.current.stop();
        for (const t of rec.current.stream.getTracks()) t.stop();
      }
    },
    [],
  );

  if (enabled === false) return null;

  async function start() {
    setError(null);
    const mime =
      typeof MediaRecorder === 'undefined'
        ? null
        : pickAudioMime((t) => MediaRecorder.isTypeSupported(t));
    if (!mime) return setError('Bu tarayıcı ses kaydetmeyi desteklemiyor.');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setError('Mikrofona izin verilmedi.');
    }
    const r = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: kbps * 1000 });
    const chunks: Blob[] = [];
    const began = Date.now();
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    r.onstop = () => {
      if (tick.current) clearInterval(tick.current);
      for (const t of stream.getTracks()) t.stop();
      const seconds = Math.min((Date.now() - began) / 1000, maxMin * 60);
      // Depo biçim denetimi parametresiz türle yapılır (audio/webm;codecs=… değil).
      void upload(new Blob(chunks, { type: audioFileType(mime).contentType }), mime, seconds);
    };
    rec.current = r;
    r.start(1000);
    setSecs(0);
    setPhase('rec');
    tick.current = setInterval(() => {
      const s = (Date.now() - began) / 1000;
      setSecs(s);
      if (s >= maxMin * 60) stop();
    }, 250);
  }

  function stop() {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }

  async function upload(blob: Blob, mime: string, seconds: number) {
    setPhase('saving');
    try {
      const id = await ensureId();
      if (!id) throw new Error('Not kaydedilemedi.');
      const { contentType, ext } = audioFileType(mime);
      const a = await addAudio(id, audioPath(me, id, ext), blob, contentType, seconds);
      draft.audios = [...draft.audios, a];
      setAudios(draft.audios);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setError(/en fazla|en çok|kapalı/.test(m) ? m : 'Sesli not kaydedilemedi. Yeniden dene.');
    } finally {
      setPhase('idle');
    }
  }

  async function remove(a: NoteAudio) {
    try {
      await removeAudio(a);
      draft.audios = draft.audios.filter((x) => x.id !== a.id);
      setAudios(draft.audios);
      setConfirm(null);
    } catch {
      setError('Silinemedi. Yeniden dene.');
    }
  }
  const full = audios.length >= maxCount;

  return (
    <div className="card note-box">
      <div className="note-head">
        <b>Sesli notlar{audios.length > 0 && ` (${audios.length})`}</b>
        <span className="muted">Görüşme değil, yalnız senin anlatımın</span>
      </div>
      {phase === 'rec' ? (
        <div className="voice-row">
          <button type="button" className="rec-btn on" onClick={stop} aria-label="Kaydı durdur">
            <span className="rec-stop" />
          </button>
          <div>
            <b>Kaydediliyor</b>
            <span className="muted">
              {fmtSeconds(secs)} / en çok {maxMin} dakika
            </span>
          </div>
          <span className="rec-wave" aria-hidden="true" />
          <button type="button" className="secondary" onClick={stop}>
            Durdur
          </button>
        </div>
      ) : (
        <>
          {audios.map((a, k) => (
            <div className="voice-row" key={a.id}>
              <span className="muted">{k + 1}.</span>
              <AudioPlayer path={a.path} seconds={a.seconds} />
              {confirm === a.id ? (
                <>
                  <button type="button" className="link danger" onClick={() => void remove(a)}>
                    Evet, sil
                  </button>
                  <button type="button" className="link" onClick={() => setConfirm(null)}>
                    Vazgeç
                  </button>
                </>
              ) : (
                <button type="button" className="link danger" onClick={() => setConfirm(a.id)}>
                  Sil
                </button>
              )}
            </div>
          ))}
          {full ? (
            <p className="muted" style={{ margin: 0 }}>
              Bu görüşme için en fazla {maxCount} sesli not eklenebilir. Yenisi için birini sil.
            </p>
          ) : (
            <div className="voice-row">
              <button
                type="button"
                className="rec-btn"
                disabled={phase === 'saving'}
                onClick={() => void start()}
                aria-label="Sesli not ekle"
              >
                <Icon name="mic" />
              </button>
              <span className="muted">
                {phase === 'saving'
                  ? 'Kaydediliyor…'
                  : `${audios.length ? 'Yeni sesli not ekle' : 'Kaydı başlat'} · her biri en çok ${maxMin} dakika`}
              </span>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Ses yalnız "Dinle"ye basınca indirilir (kısa ömürlü imzalı adres). */
export function AudioPlayer({
  path,
  seconds,
  warn,
}: {
  path: string;
  seconds: number;
  /** Görüşme sürerken: hoparlörden çalarsa danışan duyabilir. */
  warn?: boolean;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [asked, setAsked] = useState(false);
  if (warn && asked && !src)
    return (
      <span className="row tight">
        <span className="muted">Danışan duyabilir, kulaklık kullan.</span>
        <button
          type="button"
          className="play-btn"
          onClick={() =>
            void audioUrl(path)
              .then(setSrc)
              .catch(() => setErr(true))
          }
        >
          <Icon name="play" /> {err ? 'Açılamadı, yeniden dene' : 'Yine de dinle'}
        </button>
      </span>
    );
  if (src) {
    // biome-ignore lint/a11y/useMediaCaption: uzmanın kendi sesli notu; altyazısı yok
    return <audio className="note-audio" src={src} controls autoPlay />;
  }
  return (
    <button
      type="button"
      className="play-btn"
      onClick={() =>
        warn
          ? setAsked(true)
          : void audioUrl(path)
              .then(setSrc)
              .catch(() => setErr(true))
      }
    >
      <Icon name="play" /> {err ? 'Açılamadı, yeniden dene' : `Dinle · ${fmtSeconds(seconds)}`}
    </button>
  );
}

/** Bir randevunun notunu düzenleme (yazılı + sesli). Kapanırken bekleyen yazı kaydedilir. */
export function NoteEditor({
  appointmentId,
  workspaceId,
  me,
  onClose,
}: {
  appointmentId: string;
  workspaceId: string;
  me: string;
  onClose: () => void;
}) {
  const draft = useMemo(() => newDraft(appointmentId), [appointmentId]);
  const note = useSessionNote(draft);
  return (
    <div className="stack">
      <NoteBox note={note} title="Yazılı not" autoFocus />
      <VoiceNote workspaceId={workspaceId} me={me} draft={draft} ensureId={note.ensureId} />
      <div className="row">
        <button type="button" onClick={() => void note.flush().then(onClose)}>
          Bitti
        </button>
      </div>
    </div>
  );
}

export const noteHasContent = (n: { body: string; audios: unknown[] } | null | undefined) =>
  !!n && (n.body.trim() !== '' || n.audios.length > 0);

/**
 * Bir randevunun görüşme notu (Ajanda kartı ve danışan sayfası Randevular).
 * Yalnız randevunun uzmanına gösterilmeli; sunucu da yalnız yazan uzmana açar.
 * `initial` verilmezse kart açılınca tek sorguyla yüklenir; ses yalnız "Dinle"de iner.
 */
export function AppointmentNote({
  appointmentId,
  workspaceId,
  me,
  initial,
  onChanged,
}: {
  appointmentId: string;
  workspaceId: string;
  me: string;
  initial?: NoteRow | null;
  onChanged?: (hasContent: boolean) => void;
}) {
  const [note, setNote] = useState<NoteRow | null | undefined>(initial);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('session_notes')
      .select(NOTE_COLUMNS)
      .eq('appointment_id', appointmentId)
      .maybeSingle();
    const n = (data as unknown as NoteRow | null) ?? null;
    setNote(n);
    return n;
  }, [appointmentId]);
  useEffect(() => {
    if (initial === undefined) void load();
    else setNote(initial);
  }, [initial, load]);

  async function remove() {
    if (!note) return;
    try {
      await deleteNote(note);
      setNote(null);
      setConfirm(false);
      onChanged?.(false);
    } catch {
      setError('Not silinemedi. Yeniden dene.');
    }
  }

  if (editing)
    return (
      <NoteEditor
        appointmentId={appointmentId}
        workspaceId={workspaceId}
        me={me}
        onClose={() => {
          setEditing(false);
          void load().then((n) => onChanged?.(noteHasContent(n)));
        }}
      />
    );
  if (note === undefined) return <p className="muted">Not yükleniyor…</p>;
  const audios = [...(note?.audios ?? [])].sort((x, y) => x.created_at.localeCompare(y.created_at));
  return (
    <div className="appt-note">
      <div className="note-meta">
        <b>
          <Icon name="pen" /> Görüşme notu
        </b>
        <span className="row tight">
          <button type="button" className="link" onClick={() => setEditing(true)}>
            {noteHasContent(note) ? 'Düzenle' : '+ Not ekle'}
          </button>
          {note &&
            (confirm ? (
              <>
                <button type="button" className="link danger" onClick={() => void remove()}>
                  Evet, sil
                </button>
                <button type="button" className="link" onClick={() => setConfirm(false)}>
                  Vazgeç
                </button>
              </>
            ) : (
              <button type="button" className="link danger" onClick={() => setConfirm(true)}>
                Sil
              </button>
            ))}
        </span>
      </div>
      {note?.body && <div className="pre-line">{note.body}</div>}
      {audios.map((a) => (
        <AudioPlayer key={a.id} path={a.path} seconds={a.seconds} />
      ))}
      {!noteHasContent(note) && <span className="muted">Yalnız sen görürsün.</span>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/**
 * "Geçen görüşmeden": bu danışanla önceki, içi dolu en son kendi notum.
 * Kapalı başlar; kapalıyken gövde ne ekranda ne ağda. Not yoksa hiç çıkmaz.
 */
export function PrevNote({
  clientId,
  before,
  inCall,
  dark,
}: {
  clientId: string;
  /** Sıradaki randevunun başlangıcı: bundan önceki randevular. */
  before: string;
  inCall?: boolean;
  dark?: boolean;
}) {
  const [ref, setRef] = useState<PrevNoteRef | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<NoteRow | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let alive = true;
    setRef(null);
    setOpen(false);
    setNote(null);
    void loadPrevNoteRef(clientId, before).then((r) => {
      if (alive) setRef(r);
    });
    return () => {
      alive = false;
    };
  }, [clientId, before]);

  useEffect(() => {
    if (!open || !ref || note) return;
    let alive = true;
    void loadNoteBody(ref.id).then((n) => {
      if (alive) setNote(n);
    });
    return () => {
      alive = false;
    };
  }, [open, ref, note]);

  if (!ref) return null;
  const day = new Date(ref.appointment.starts_at).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
  });
  const body = note?.body.trim() ?? '';
  const long = body.length > 280 || body.split('\n').length > 4;
  const audios = [...(note?.audios ?? [])].sort((x, y) => x.created_at.localeCompare(y.created_at));
  return (
    <div className={`prev-note${dark ? ' on-dark' : ''}`}>
      <button
        type="button"
        className="prev-note-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="pen" /> Geçen görüşmeden · {day}
        <span className="prev-note-caret">{open ? '▾' : '›'}</span>
      </button>
      {open && (
        <div className="prev-note-body">
          {!note ? (
            <span className="muted">Yükleniyor…</span>
          ) : (
            <>
              {body && <p className={`note-text${long && !more ? ' clamp' : ''}`}>{body}</p>}
              {long && (
                <button type="button" className="link" onClick={() => setMore((m) => !m)}>
                  {more ? 'Daha az göster' : 'Devamını oku'}
                </button>
              )}
              {audios.map((a) => (
                <AudioPlayer key={a.id} path={a.path} seconds={a.seconds} warn={!!inCall} />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
