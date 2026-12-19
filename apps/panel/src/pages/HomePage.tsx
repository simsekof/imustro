import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ActivityList } from '../components/ActivityList';
import { AppointmentCard } from '../components/AppointmentCard';
import { PublicRequests } from '../components/PublicRequests';
import { RequestList } from '../components/RequestList';
import { PrevNote } from '../components/SessionNote';
import { Avatar, avatarColor, Icon, IconBadge, PageHead, todayLabel } from '../components/ui';
import { type ActivityItem, loadActivity, loadOverdue, type OverdueItem } from '../lib/activity';
import { type Appt, loadAppointments } from '../lib/appointments';
import { type ClinicWeek, loadClinicWeek } from '../lib/clinicStats';
import { supabase } from '../lib/supabase';
import { useMyName } from '../lib/useMyName';

const hm = (d: Date) => d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const DAY = 86_400_000;

/**
 * Genel bakış. Uzman kendi gününü görür (sıradaki görüşme, ilgilenmesi
 * gerekenler, günün akışı); sahip/yönetici ayrıca kliniğin haftasını görür.
 * Yönetici özetinde yalnız sayılar ve takvim vardır: seans içeriği, mesajlar ve
 * duygu notları yöneticiye gösterilmez.
 */
export function HomePage() {
  const { current, session } = useAuth();
  const myRoles = current?.roles ?? [];
  const isExpert = myRoles.includes('expert');
  const isManager = myRoles.includes('owner') || myRoles.includes('admin');
  return (
    <section className="stack wide" style={{ gap: 22 }}>
      {isExpert || !isManager ? (
        <ExpertDay wsId={current?.id ?? null} me={session?.user.id ?? ''} />
      ) : null}
      {isManager && current && <ClinicWeekView wsId={current.id} standalone={!isExpert} />}
    </section>
  );
}

function ExpertDay({ wsId, me }: { wsId: string | null; me: string }) {
  const navigate = useNavigate();
  const myName = useMyName(me);
  const [appts, setAppts] = useState<Appt[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [late, setLate] = useState<OverdueItem[]>([]);

  const load = useCallback(async () => {
    if (!wsId || !me) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const [a, act, u, o] = await Promise.all([
      loadAppointments({
        workspaceId: wsId,
        expertId: me,
        from: start,
        to: new Date(start.getTime() + 8 * DAY),
        limit: 80,
      }),
      loadActivity({ workspaceId: wsId, since: new Date(Date.now() - 7 * DAY), limit: 30 }),
      supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('expert_id', me)
        .neq('sender_id', me)
        .is('read_at', null),
      loadOverdue(wsId),
    ]);
    setAppts(a.filter((x) => x.status !== 'cancelled'));
    setActivity(act);
    setUnread(u.count ?? 0);
    setLate(o);
  }, [wsId, me]);
  useEffect(() => {
    void load();
  }, [load]);

  const dayEnd = new Date();
  dayEnd.setHours(24, 0, 0, 0);
  const today = appts.filter((a) => new Date(a.starts_at) < dayEnd);
  const now = Date.now();
  const next = appts.find(
    (a) =>
      a.status === 'scheduled' && new Date(a.starts_at).getTime() + a.duration_min * 60_000 > now,
  );
  const alerts = activity.filter((x) => x.kind === 'alert');
  const fresh = activity.filter((x) => x.kind !== 'alert').slice(0, 6);
  const firstName = myName.split(/\s+/).find((p) => !/\.$/.test(p)) ?? '';

  return (
    <>
      <PageHead
        eyebrow={todayLabel()}
        title={
          <>
            Merhaba{firstName ? ` ${firstName}` : ''},{' '}
            {today.length === 0 ? 'bugün görüşmen yok' : `bugün ${today.length} görüşmen var`}
          </>
        }
      >
        {unread > 0 && (
          <Link className="btn secondary" to="/mesajlar">
            <Icon name="message" />
            {unread} okunmamış mesaj
          </Link>
        )}
        <Link className="btn" to="/takvim">
          <Icon name="plus" />
          Randevu ver
        </Link>
      </PageHead>

      <div className="grid-2">
        <div className="stack" style={{ gap: 22 }}>
          {next ? (
            <NextCard
              a={next}
              activity={activity}
              onOpen={() => navigate(`/danisanlar/${next.client_id}`)}
            />
          ) : (
            <div className="hero">
              <span className="eyebrow">Sıradaki</span>
              <div className="big">Önümüzdeki 7 günde planlı görüşme yok</div>
              <div className="row">
                <Link className="btn" to="/takvim">
                  Ajandaya git
                </Link>
              </div>
            </div>
          )}

          {wsId && me && (
            <>
              <RequestList workspaceId={wsId} me={me} title="Bekleyen randevu istekleri" />
              <PublicRequests workspaceId={wsId} expertId={me} />
            </>
          )}

          {(alerts.length > 0 || late.length > 0) && (
            <div className="card">
              <div className="card-head">
                <h2>İlgilenmen gerekenler</h2>
              </div>
              {alerts.map((x) => (
                <Link className="prow" key={x.key} to={x.href ?? `/danisanlar/${x.clientId}`}>
                  <Avatar name={x.clientName} id={x.clientId} />
                  <div>
                    <b>{x.clientName}</b>
                    <span className="muted">{x.title}</span>
                  </div>
                  <span className="chip red">Uyarı</span>
                </Link>
              ))}
              {late.map((x) => (
                <Link className="prow" key={x.assignmentId} to={`/danisanlar/${x.clientId}`}>
                  <Avatar name={x.clientName} id={x.clientId} />
                  <div>
                    <b>{x.clientName}</b>
                    <span className="muted">
                      {x.instrumentName} {x.daysLate} gündür bekliyor
                    </span>
                  </div>
                  <span className="chip yellow">Gecikti</span>
                </Link>
              ))}
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h2>Yeni gelenler</h2>
              <span className="muted">Son 7 gün</span>
            </div>
            <ActivityList items={fresh} showClient />
          </div>
        </div>

        <div className="stack" style={{ gap: 22 }}>
          <DayFlow appts={today} nextId={next?.id ?? null} />
          {today.length > 0 && (
            <details className="card manage">
              <summary>Bugünkü randevuları yönet (tamamla, ertele, iptal)</summary>
              <div className="stack" style={{ marginTop: 12 }}>
                {today.map((a) => (
                  <AppointmentCard key={a.id} a={a} me={me} onChanged={load} />
                ))}
              </div>
            </details>
          )}
        </div>
      </div>
    </>
  );
}

function NextCard({
  a,
  activity,
  onOpen,
}: {
  a: Appt;
  activity: ActivityItem[];
  onOpen: () => void;
}) {
  const start = new Date(a.starts_at);
  const mins = Math.round((start.getTime() - Date.now()) / 60_000);
  const sameDay = start.toDateString() === new Date().toDateString();
  const when =
    mins <= 0
      ? 'Şu an'
      : mins < 60
        ? `${mins} dakika sonra`
        : sameDay
          ? `${Math.floor(mins / 60)} saat sonra`
          : start.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  const mine = activity.filter((x) => x.clientId === a.client_id);
  const count = (k: ActivityItem['kind']) => mine.filter((x) => x.kind === k).length;
  const chips = [
    count('assessment') && `${count('assessment')} ölçek geldi`,
    count('exercise') && `${count('exercise')} ödev geldi`,
    count('mood') && `${count('mood')} not paylaştı`,
  ].filter(Boolean) as string[];
  return (
    <div className="hero">
      <span className="eyebrow">Sıradaki · {when}</span>
      <div className="big">
        {hm(start)} · {a.client?.display_name || 'Danışan'}
      </div>
      <span style={{ color: 'rgb(255 255 255 / 0.8)' }}>
        {a.duration_min} dk · {a.mode === 'online' ? 'çevrim içi' : 'yüz yüze'}
      </span>
      {chips.length > 0 && (
        <div className="row">
          {chips.map((c) => (
            <span className="chip" key={c}>
              {c}
            </span>
          ))}
        </div>
      )}
      <PrevNote clientId={a.client_id} before={a.starts_at} dark />
      <div className="row" style={{ marginTop: 6 }}>
        {a.mode === 'online' && (
          <Link className="btn" to={`/gorusme/${a.id}`}>
            <Icon name="video" />
            Görüşmeye katıl
          </Link>
        )}
        <button type="button" className="ghost" onClick={onOpen}>
          Önce göz at
        </button>
      </div>
    </div>
  );
}

/** Günün akışı: saat saat; dolu saatte görüşme, boş saatte "Boş". */
function DayFlow({ appts, nextId }: { appts: Appt[]; nextId: string | null }) {
  const hours = useMemo(() => {
    const hs = appts.map((a) => new Date(a.starts_at).getHours());
    const from = Math.min(9, ...hs);
    const to = Math.max(17, ...hs);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }, [appts]);
  const free = hours.filter((h) => !appts.some((a) => new Date(a.starts_at).getHours() === h));
  return (
    <div className="card">
      <div className="card-head">
        <h2>Bugünün akışı</h2>
        <span className="muted">{free.length} saat boş</span>
      </div>
      {hours.map((h) => {
        const inHour = appts.filter((a) => new Date(a.starts_at).getHours() === h);
        if (inHour.length === 0)
          return (
            <div className="flow-row" key={h}>
              <span>{String(h).padStart(2, '0')}:00</span>
              <i>Boş</i>
            </div>
          );
        return inHour.map((a) => {
          const status =
            a.status === 'completed'
              ? 'yapıldı'
              : a.status === 'no_show'
                ? 'gelmedi'
                : a.mode === 'online'
                  ? 'çevrim içi'
                  : 'yüz yüze';
          return (
            <div className={`flow-row${a.id === nextId ? ' now' : ''}`} key={a.id}>
              <span>{hm(new Date(a.starts_at))}</span>
              <Link
                to={`/danisanlar/${a.client_id}`}
                style={{ '--a': avatarColor(a.client_id) } as CSSProperties}
              >
                {a.client?.display_name || 'Danışan'}
                <span>
                  {a.duration_min} dk · {status}
                </span>
              </Link>
            </div>
          );
        });
      })}
    </div>
  );
}

function ClinicWeekView({ wsId, standalone }: { wsId: string; standalone: boolean }) {
  const [w, setW] = useState<ClinicWeek | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadClinicWeek(wsId).then(setW, (e: Error) => setError(e.message));
  }, [wsId]);
  const range = useMemo(() => {
    const d = new Date();
    const mon = new Date(d);
    mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const sun = new Date(mon.getTime() + 6 * DAY);
    const f = (x: Date) => x.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
    return `${f(mon)} – ${f(sun)} haftası`;
  }, []);
  const roomy = w?.experts.filter((e) => e.occupancy !== null && e.occupancy < 50 && !e.suspended);
  const todayExperts = w?.experts.filter((e) => e.todaySessions > 0) ?? [];

  return (
    <>
      {standalone ? (
        <PageHead eyebrow={range} title="Kliniğin bu haftası">
          <Link className="btn" to="/ekip">
            <Icon name="plus" />
            Kişi davet et
          </Link>
        </PageHead>
      ) : (
        <div className="page-head" style={{ marginTop: 10 }}>
          <div>
            <span className="eyebrow">{range}</span>
            <h2 style={{ fontSize: '1.35rem' }}>Kliniğin bu haftası</h2>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {w && (
        <>
          <div className="grid-3">
            <div className="card stat">
              <IconBadge name="users" />
              <div>
                <strong>{w.activeClients}</strong>
                <b>etkin danışan</b>
                <span className="muted">Bu ay {w.newClientsThisMonth} yeni katılım</span>
              </div>
            </div>
            <div className="card stat">
              <IconBadge name="calendar" tone="#dbe7f8" />
              <div>
                <strong>{w.sessionsDone + w.sessionsAhead}</strong>
                <b>görüşme, bu hafta</b>
                <span className="muted">
                  {w.sessionsDone} yapıldı, {w.sessionsAhead} sırada
                </span>
              </div>
            </div>
            <div className="card stat">
              <IconBadge name="team" tone="#fdeeb9" />
              <div>
                <strong>{w.experts.filter((e) => !e.suspended).length}</strong>
                <b>uzman</b>
                <span className="muted">
                  {w.pendingInvites > 0
                    ? `${w.pendingInvites} davet yanıt bekliyor`
                    : 'Bekleyen davet yok'}
                </span>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <h2>Uzmanların doluluğu</h2>
                <span className="muted">Uygun saatlerinin dolu kısmı</span>
              </div>
              {w.experts.length === 0 && <p className="muted">Henüz uzman yok.</p>}
              {w.experts.map((e) => (
                <div className="prow" key={e.id}>
                  <Avatar name={e.name} id={e.id} />
                  <div>
                    <div className="card-head" style={{ margin: '0 0 6px' }}>
                      <b>{e.name}</b>
                      <span className="muted">
                        {e.sessions} görüşme
                        {e.occupancy !== null ? ` · %${e.occupancy}` : ' · uygun saat girilmemiş'}
                      </span>
                    </div>
                    <span className="bar">
                      <i style={{ width: `${e.occupancy ?? 0}%` }} />
                    </span>
                  </div>
                </div>
              ))}
              {roomy && roomy.length > 0 && (
                <div
                  className="card"
                  style={{ background: 'var(--soft)', border: 0, boxShadow: 'none', marginTop: 12 }}
                >
                  <b>{roomy.map((e) => e.name).join(', ')} için yer var</b>
                  <br />
                  <span className="muted">Yeni danışanları bu uzmanlara yönlendirebilirsin.</span>
                </div>
              )}
            </div>

            <div className="stack" style={{ gap: 22 }}>
              <div className="card">
                <div className="card-head">
                  <h2>Yapılacaklar</h2>
                </div>
                {w.unassigned === 0 && w.pendingInvites === 0 && (
                  <p className="muted">Şu an bekleyen bir iş yok.</p>
                )}
                {w.unassigned > 0 && (
                  <Link className="prow" to="/danisanlar?uzmansiz=1">
                    <IconBadge name="users" tone="#fbe3cf" />
                    <div>
                      <b>{w.unassigned} danışanın uzmanı yok</b>
                      <span className="muted">Bir uzmana atanmayı bekliyor</span>
                    </div>
                    <span className="chip">Ata</span>
                  </Link>
                )}
                {w.pendingInvites > 0 && (
                  <Link className="prow" to="/ekip">
                    <IconBadge name="team" tone="#dbe7f8" />
                    <div>
                      <b>{w.pendingInvites} davet yanıt bekliyor</b>
                      <span className="muted">Henüz kullanılmadı</span>
                    </div>
                    <span className="chip">Gör</span>
                  </Link>
                )}
              </div>
              <div className="card">
                <div className="card-head">
                  <h2>Bugünkü görüşmeler</h2>
                  <span className="muted">
                    {todayExperts.reduce((s, e) => s + e.todaySessions, 0)} görüşme
                  </span>
                </div>
                {todayExperts.length === 0 && <p className="muted">Bugün görüşme yok.</p>}
                {todayExperts.map((e) => (
                  <div className="prow" key={e.id}>
                    <Avatar name={e.name} id={e.id} />
                    <div>
                      <b>{e.name}</b>
                      <span className="muted">
                        {e.todaySessions} görüşme
                        {e.firstToday ? ` · ilki ${hm(new Date(e.firstToday))}` : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className="privacy-note">
            <Icon name="lock" />
            Seans içeriği, mesajlar ve paylaşılan duygu notları yalnız danışanın kendi uzmanına
            görünür; kurum yöneticisi okuyamaz.
          </p>
        </>
      )}
    </>
  );
}
