import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { AppointmentCard } from '../components/AppointmentCard';
import { AvailabilityEditor } from '../components/AvailabilityEditor';
import { BookForm } from '../components/BookForm';
import { type Appt, loadAppointments } from '../lib/appointments';
import { useMyClients } from '../lib/useMyClients';

/** Takvim ve randevular: yaklaşanlar gün gün, yeni randevu, uygun saatler. */
export function CalendarPage() {
  const { current, session, roles } = useAuth();
  const ws = current?.id ?? null;
  const me = session?.user.id ?? '';
  const manager = roles.includes('owner') || roles.includes('admin');
  const [all, setAll] = useState(false);
  const [past, setPast] = useState(false);
  const [rows, setRows] = useState<Appt[]>([]);
  const [error, setError] = useState<string | null>(null);
  const clients = useMyClients(ws);

  const load = useCallback(async () => {
    if (!ws) return;
    const now = Date.now();
    try {
      setRows(
        await loadAppointments({
          workspaceId: ws,
          ...(all && manager ? {} : { expertId: me }),
          ...(past
            ? { from: new Date(now - 60 * 86_400_000), to: new Date(now) }
            : { from: new Date(now - 6 * 3_600_000) }),
        }),
      );
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [ws, me, all, manager, past]);
  useEffect(() => {
    void load();
  }, [load]);

  const byDay = useMemo(() => {
    const m = new Map<string, Appt[]>();
    const list = past ? [...rows].reverse() : rows;
    for (const a of list) {
      const k = new Date(a.starts_at).toLocaleDateString('tr-TR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return m;
  }, [rows, past]);

  if (!ws) return null;
  return (
    <section className="stack">
      <h1>Takvim ve randevular</h1>
      <div className="row">
        <button type="button" className={past ? 'secondary' : ''} onClick={() => setPast(false)}>
          Yaklaşanlar
        </button>
        <button type="button" className={past ? '' : 'secondary'} onClick={() => setPast(true)}>
          Geçmiş
        </button>
        {manager && (
          <label className="row">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            Tüm uzmanlar
          </label>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {byDay.size === 0 && <p className="muted">Bu aralıkta randevu yok.</p>}
      {[...byDay.entries()].map(([day, list]) => (
        <div key={day} className="stack">
          <h3>{day}</h3>
          {list.map((a) => (
            <AppointmentCard key={a.id} a={a} me={me} onChanged={load} />
          ))}
        </div>
      ))}
      <fieldset className="card stack">
        <legend>Yeni randevu</legend>
        <BookForm workspaceId={ws} clients={clients} onBooked={load} />
      </fieldset>
      <fieldset className="card stack">
        <legend>Uygun saatlerim</legend>
        <AvailabilityEditor workspaceId={ws} expertId={me} />
      </fieldset>
    </section>
  );
}
