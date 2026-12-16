import { useEffect, useState } from 'react';
import { localInput } from '../lib/appointments';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

const NONE: readonly number[] = [];

/** Uzman randevu verir: süre ayardaki listeden, zaman serbest (çakışmayı sunucu denetler). */
export function BookForm({
  workspaceId,
  clients,
  clientId,
  onBooked,
}: {
  workspaceId: string;
  clients?: { id: string; name: string }[];
  clientId?: string;
  onBooked: () => void;
}) {
  const durations = useSetting('sessions.durations', { workspaceId }) ?? NONE;
  const [client, setClient] = useState(clientId ?? '');
  const [duration, setDuration] = useState<number | null>(null);
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 86_400_000);
    d.setMinutes(0, 0, 0);
    return localInput(d);
  });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (duration === null && durations.length) setDuration(durations[durations.length - 1] ?? null);
  }, [durations, duration]);

  async function book() {
    if (!client || !duration) return;
    setBusy(true);
    const { error } = await supabase.rpc('book_appointment', {
      p_workspace_id: workspaceId,
      p_client_id: client,
      p_starts_at: new Date(when).toISOString(),
      p_duration: duration,
      p_note: note,
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: 'Randevu verildi.' });
    setNote('');
    onBooked();
  }

  return (
    <div className="stack">
      {!clientId && (
        <label>
          Danışan
          <select value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">Seçin…</option>
            {(clients ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="row">
        {durations.map((d) => (
          <button
            key={d}
            type="button"
            className={d === duration ? '' : 'secondary'}
            aria-pressed={d === duration}
            onClick={() => setDuration(d)}
          >
            {d} dk
          </button>
        ))}
      </div>
      <label>
        Zaman
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </label>
      <label>
        Not (danışan görür, isteğe bağlı)
        <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" disabled={busy || !client || !duration} onClick={() => void book()}>
          Randevu ver
        </button>
        {msg && <span className={msg.ok ? 'ok' : 'error'}>{msg.text}</span>}
      </div>
    </div>
  );
}
