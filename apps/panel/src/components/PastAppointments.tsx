import { useEffect, useState } from 'react';
import type { Appt } from '../lib/appointments';
import { NOTE_COLUMNS, type NoteRow } from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { AppointmentCard } from './AppointmentCard';

const PAGE = 10;

/**
 * Danışan sayfası › Randevular › Geçmiş görüşmeler: en yenisi üstte, sayfalı.
 * Her kartta o görüşmenin notu (yalnız notu yazan uzmana; tek sorguyla yüklenir).
 */
export function PastAppointments({
  workspaceId,
  clientId,
  me,
  appts,
  onChanged,
}: {
  workspaceId: string;
  clientId: string;
  me: string;
  appts: Appt[];
  onChanged: () => void;
}) {
  const [notes, setNotes] = useState<Map<string, NoteRow> | null>(null);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    void supabase
      .from('session_notes')
      .select(NOTE_COLUMNS)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .then(({ data }) =>
        setNotes(new Map(((data ?? []) as unknown as NoteRow[]).map((n) => [n.appointment_id, n]))),
      );
  }, [workspaceId, clientId]);

  const now = Date.now();
  // Bitmiş görüşmeler (kapatılmamış olanlar da, notu yazılabilsin).
  const past = appts
    .filter((a) => new Date(a.starts_at).getTime() + a.duration_min * 60_000 <= now)
    .sort((x, y) => y.starts_at.localeCompare(x.starts_at));

  return (
    <fieldset className="card stack">
      <legend>Geçmiş görüşmeler</legend>
      {past.length === 0 && <p className="muted">Henüz geçmiş görüşme yok.</p>}
      {notes === null && past.length > 0 && <p className="muted">Yükleniyor…</p>}
      {notes &&
        past
          .slice(0, limit)
          .map((a) => (
            <AppointmentCard
              key={a.id}
              a={a}
              me={me}
              showClient={false}
              withNote
              sessionNote={notes.get(a.id) ?? null}
              onChanged={onChanged}
            />
          ))}
      {past.length > limit && (
        <button type="button" className="secondary" onClick={() => setLimit((l) => l + PAGE)}>
          Daha eski görüşmeler
        </button>
      )}
    </fieldset>
  );
}
