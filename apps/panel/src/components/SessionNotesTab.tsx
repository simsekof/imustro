import { useCallback, useEffect, useMemo, useState } from 'react';
import { type Appt, fmtWhen } from '../lib/appointments';
import {
  deleteNote,
  NOTE_COLUMNS,
  type NoteRow,
  newDraft,
  useSessionNote,
} from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { AudioPlayer, NoteBox, VoiceNote } from './SessionNote';
import { Icon } from './ui';

const PAGE = 10;

/** Bir randevunun notunu düzenleme (yazılı + sesli). */
function NoteEditor({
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

/**
 * Danışan sayfası "Görüşme notları": yalnız notu yazan uzman görür (sunucu kuralı).
 * Sayfalı; ses yalnız "Dinle"ye basınca indirilir.
 */
export function SessionNotesTab({
  workspaceId,
  clientId,
  me,
  appts,
}: {
  workspaceId: string;
  clientId: string;
  me: string;
  appts: Appt[];
}) {
  const [notes, setNotes] = useState<NoteRow[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('session_notes')
      .select(NOTE_COLUMNS)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(limit + 1);
    if (e) return setError(e.message);
    const rows = (data ?? []) as unknown as NoteRow[];
    setMore(rows.length > limit);
    setNotes(
      rows
        .slice(0, limit)
        .sort((a, b) =>
          (b.appointment?.starts_at ?? '').localeCompare(a.appointment?.starts_at ?? ''),
        ),
    );
  }, [workspaceId, clientId, limit]);
  useEffect(() => {
    void load();
  }, [load]);

  // Notu olmayan, geçmiş, iptal edilmemiş kendi randevuların (yüz yüze dahil).
  const noted = new Set(notes?.map((n) => n.appointment_id));
  const open = appts.filter(
    (a) =>
      a.expert_id === me &&
      a.status !== 'cancelled' &&
      new Date(a.starts_at).getTime() < Date.now() &&
      !noted.has(a.id),
  );

  async function remove(n: NoteRow) {
    try {
      await deleteNote(n);
      setConfirm(null);
      await load();
    } catch {
      setError('Not silinemedi. Yeniden dene.');
    }
  }

  const close = () => {
    setEditing(null);
    setAdding('');
    void load();
  };

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted">Her görüşmenin notu burada birikir.</span>
        <span className="lock-chip">
          <Icon name="lock" /> Yalnız sen görürsün
        </span>
      </div>
      {error && <p className="error">{error}</p>}

      {open.length > 0 && !adding && (
        <div className="row">
          <select
            aria-label="Not eklenecek görüşme"
            value=""
            onChange={(e) => setAdding(e.target.value)}
          >
            <option value="">+ Geçmiş bir görüşmeye not ekle…</option>
            {open.map((a) => (
              <option key={a.id} value={a.id}>
                {fmtWhen(a.starts_at)} · {a.duration_min} dk
              </option>
            ))}
          </select>
        </div>
      )}
      {adding && (
        <div className="card stack">
          <b>{fmtWhen(appts.find((a) => a.id === adding)?.starts_at ?? '')}</b>
          <NoteEditor appointmentId={adding} workspaceId={workspaceId} me={me} onClose={close} />
        </div>
      )}

      {notes === null && <p className="muted">Yükleniyor…</p>}
      {notes?.length === 0 && !adding && <p className="muted">Henüz görüşme notu yok.</p>}
      {notes?.map((n) => (
        <div className="card stack note-card" key={n.id}>
          <div className="note-meta">
            <b>{n.appointment ? fmtWhen(n.appointment.starts_at) : ''}</b>
            {editing !== n.appointment_id && (
              <span className="row tight">
                <span className="muted">{n.appointment?.duration_min} dk</span>
                <button type="button" className="link" onClick={() => setEditing(n.appointment_id)}>
                  Düzenle
                </button>
                {confirm === n.id ? (
                  <>
                    <button type="button" className="link danger" onClick={() => void remove(n)}>
                      Evet, sil
                    </button>
                    <button type="button" className="link" onClick={() => setConfirm(null)}>
                      Vazgeç
                    </button>
                  </>
                ) : (
                  <button type="button" className="link danger" onClick={() => setConfirm(n.id)}>
                    Sil
                  </button>
                )}
              </span>
            )}
          </div>
          {editing === n.appointment_id ? (
            <NoteEditor
              appointmentId={n.appointment_id}
              workspaceId={workspaceId}
              me={me}
              onClose={close}
            />
          ) : (
            <>
              {n.body && <div className="pre-line">{n.body}</div>}
              {[...n.audios]
                .sort((x, y) => x.created_at.localeCompare(y.created_at))
                .map((a) => (
                  <AudioPlayer key={a.id} path={a.path} seconds={a.seconds} />
                ))}
            </>
          )}
        </div>
      ))}
      {more && (
        <button type="button" className="secondary" onClick={() => setLimit((l) => l + PAGE)}>
          Daha eski notlar
        </button>
      )}
    </div>
  );
}
