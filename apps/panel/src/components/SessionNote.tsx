import { useEffect, useRef, useState } from 'react';
import { audioFileType, audioPath, fmtSeconds, pickAudioMime } from '../lib/noteLogic';
import {
  attachAudio,
  audioUrl,
  type NoteDraft,
  removeAudio,
  type SaveState,
  type useSessionNote,
} from '../lib/sessionNotes';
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

/** Sesli not: yalnız düğmeyle mikrofon açılır, süre sınırında durur, bitince mikrofon kapanır. */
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
  const [phase, setPhase] = useState<'idle' | 'rec' | 'saving'>('idle');
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audio, setAudio] = useState<{ path: string; seconds: number } | null>(
    draft.audioPath ? { path: draft.audioPath, seconds: draft.audioSeconds ?? 0 } : null,
  );
  const rec = useRef<MediaRecorder | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  // Not taslağı sonradan yüklenirse mevcut sesi göster.
  useEffect(() => {
    if (!audio && draft.audioPath)
      setAudio({ path: draft.audioPath, seconds: draft.audioSeconds ?? 0 });
  }, [audio, draft.audioPath, draft.audioSeconds]);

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
      const path = audioPath(me, id, ext);
      await attachAudio(id, path, blob, contentType, seconds);
      draft.audioPath = path;
      draft.audioSeconds = Math.round(seconds);
      setAudio({ path, seconds: Math.round(seconds) });
    } catch {
      setError('Sesli not kaydedilemedi. Yeniden dene.');
    } finally {
      setPhase('idle');
    }
  }

  async function remove() {
    if (!audio || !draft.id) return;
    try {
      await removeAudio(draft.id, audio.path);
      draft.audioPath = null;
      draft.audioSeconds = null;
      setAudio(null);
    } catch {
      setError('Silinemedi. Yeniden dene.');
    }
  }

  return (
    <div className="card note-box">
      <div className="note-head">
        <b>Sesli not</b>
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
          {audio && (
            <div className="voice-row">
              <AudioPlayer path={audio.path} seconds={audio.seconds} />
              <button type="button" className="link danger" onClick={() => void remove()}>
                Sil
              </button>
            </div>
          )}
          <div className="voice-row">
            <button
              type="button"
              className="rec-btn"
              disabled={phase === 'saving'}
              onClick={() => void start()}
              aria-label={audio ? 'Yeniden kaydet' : 'Kaydı başlat'}
            >
              <Icon name="mic" />
            </button>
            <span className="muted">
              {phase === 'saving'
                ? 'Kaydediliyor…'
                : audio
                  ? 'Yeniden kaydet (eskisinin yerine geçer)'
                  : `Kaydı başlat · en çok ${maxMin} dakika`}
            </span>
          </div>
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
export function AudioPlayer({ path, seconds }: { path: string; seconds: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  if (src) {
    // biome-ignore lint/a11y/useMediaCaption: uzmanın kendi sesli notu; altyazısı yok
    return <audio className="note-audio" src={src} controls autoPlay />;
  }
  return (
    <button
      type="button"
      className="play-btn"
      onClick={() =>
        void audioUrl(path)
          .then(setSrc)
          .catch(() => setErr(true))
      }
    >
      <Icon name="play" /> {err ? 'Açılamadı, yeniden dene' : `Dinle · ${fmtSeconds(seconds)}`}
    </button>
  );
}
