import { useState } from 'react';
import type { Appt } from '../lib/appointments';
import { noteTargetIds } from '../lib/noteLogic';
import { useNotesFor } from '../lib/sessionNotes';
import { AppointmentCard } from './AppointmentCard';

const PAGE = 10;

/**
 * Danışan sayfası › Randevular › Geçmiş görüşmeler: en yenisi üstte, sayfalı.
 * Her kartta o görüşmenin notu (yalnız notu yazan uzmana; tek sorguyla yüklenir).
 */
export function PastAppointments({
  me,
  appts,
  onChanged,
}: {
  me: string;
  appts: Appt[];
  onChanged: () => void;
}) {
  const [limit, setLimit] = useState(PAGE);

  const now = Date.now();
  // Bitmiş görüşmeler (kapatılmamış olanlar da, notu yazılabilsin).
  const past = appts
    .filter((a) => new Date(a.starts_at).getTime() + a.duration_min * 60_000 <= now)
    .sort((x, y) => y.starts_at.localeCompare(x.starts_at));
  const shown = past.slice(0, limit);
  // Yalnız görünen dilimin notları; "Daha eski görüşmeler" yalnız yeni dilimi çeker.
  // Başka uzmanın görüşmeleri de sorulur: devreden uzman notunu paylaştıysa sunucu verir.
  const { notes, has } = useNotesFor([
    ...noteTargetIds(shown, me),
    ...shown.filter((a) => a.expert_id !== me && a.status !== 'cancelled').map((a) => a.id),
  ]);
  const ready = (a: Appt) => has(a.id) || a.status === 'cancelled';

  return (
    <fieldset className="card stack">
      <legend>Geçmiş görüşmeler</legend>
      {past.length === 0 && <p className="muted">Henüz geçmiş görüşme yok.</p>}
      {!shown.every(ready) && <p className="muted">Yükleniyor…</p>}
      {shown.filter(ready).map((a) => (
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
