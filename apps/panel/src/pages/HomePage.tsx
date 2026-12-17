import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ActivityList } from '../components/ActivityList';
import { AppointmentCard } from '../components/AppointmentCard';
import { type ActivityItem, loadActivity, loadOverdue, type OverdueItem } from '../lib/activity';
import { type Appt, loadAppointments } from '../lib/appointments';
import { KIND_LABEL } from '../lib/labels';
import { supabase } from '../lib/supabase';

/** Genel bakış: bugünkü görüşmeler, okunmamış mesajlar ve son 7 günde gelenler. */
export function HomePage() {
  const { current, session } = useAuth();
  const ws = current?.id ?? null;
  const me = session?.user.id ?? '';
  const [today, setToday] = useState<Appt[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [late, setLate] = useState<OverdueItem[]>([]);

  const load = useCallback(async () => {
    if (!ws || !me) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86_400_000);
    const [a, act, u, o] = await Promise.all([
      loadAppointments({ workspaceId: ws, expertId: me, from: start, to: end }),
      loadActivity({ workspaceId: ws, since: new Date(Date.now() - 7 * 86_400_000), limit: 30 }),
      supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('expert_id', me)
        .neq('sender_id', me)
        .is('read_at', null),
      loadOverdue(ws),
    ]);
    setToday(a.filter((x) => x.status !== 'cancelled'));
    setActivity(act);
    setUnread(u.count ?? 0);
    setLate(o);
  }, [ws, me]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="stack">
      <h1>Genel bakış</h1>
      {current && (
        <p className="muted">
          {current.brand.displayName} · {KIND_LABEL[current.kind]}
        </p>
      )}
      {(activity.some((x) => x.kind === 'alert') || late.length > 0) && (
        <fieldset className="card stack alert-card">
          <legend>İlgilenmen gerekenler</legend>
          {activity.some((x) => x.kind === 'alert') && (
            <ActivityList items={activity.filter((x) => x.kind === 'alert')} showClient />
          )}
          {late.length > 0 && (
            <ul className="stack late-list">
              {late.map((x) => (
                <li key={x.assignmentId}>
                  <span className="pill draft-pill">Gecikti</span>{' '}
                  <Link to={`/danisanlar/${x.clientId}`}>{x.clientName}</Link> · {x.instrumentName}{' '}
                  {x.daysLate} gündür doldurulmadı
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}
      <fieldset className="card stack">
        <legend>Bugünkü görüşmeler</legend>
        {today.length === 0 ? (
          <p className="muted">
            Bugün görüşme yok. <Link to="/takvim">Takvime git</Link>
          </p>
        ) : (
          today.map((a) => <AppointmentCard key={a.id} a={a} me={me} onChanged={load} />)
        )}
      </fieldset>
      {unread > 0 && (
        <p className="card">
          <Link to="/mesajlar">{unread} okunmamış mesaj</Link>
        </p>
      )}
      <fieldset className="card stack">
        <legend>Son 7 günde gelenler</legend>
        <ActivityList items={activity.filter((x) => x.kind !== 'alert')} showClient />
      </fieldset>
    </section>
  );
}
