import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ReminderButton } from '../components/ApptExtras';
import { AvailabilityEditor } from '../components/AvailabilityEditor';
import { BoardRequests } from '../components/BoardRequests';
import { BookPanel, type BookTarget } from '../components/BookPanel';
import { IntakeDialog } from '../components/IntakeDialog';
import { SecretaryTerms } from '../components/SecretaryTerms';
import { TimeOffEditor } from '../components/TimeOffEditor';
import { Avatar } from '../components/ui';
import { fmtWhen, STATUS_LABEL } from '../lib/appointments';
import { fmtDate } from '../lib/labels';
import {
  type BoardAppt,
  type BoardHome,
  type BoardRequest,
  can,
  expertTone,
  hm,
  INTAKE_LABEL,
  loadBoard,
  loadBoardHome,
  loadBoardRequests,
  placeText,
} from '../lib/secretary';
import { supabase } from '../lib/supabase';

const START_H = 8;
const END_H = 21;
const PX_PER_MIN = 1.1;
const HOURS = Array.from({ length: END_H - START_H }, (_, i) => START_H + i);

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * Randevu panosu (sekreter ve klinik yöneticisi): seçilen günün tüm uzmanları
 * ya da odaları yan yana. Yalnız saat, ad, yer, telefon (yetkiyle) ve form
 * durumu görünür; notlar ve terapi bilgisi sunucudan hiç gelmez.
 */
export function BoardPage() {
  const { current } = useAuth();
  const ws = current?.id ?? null;
  const [params, setParams] = useSearchParams();
  const [home, setHome] = useState<BoardHome | null>(null);
  const [day, setDay] = useState(() => dayStart(new Date()));
  const [view, setView] = useState<'experts' | 'rooms'>('experts');
  const [appts, setAppts] = useState<BoardAppt[]>([]);
  const [requests, setRequests] = useState<BoardRequest[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [target, setTarget] = useState<BookTarget | null>(null);
  const [intake, setIntake] = useState<{ id: string; name: string; when: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadHome = useCallback(() => {
    if (!ws) return;
    void loadBoardHome(ws)
      .then(setHome)
      .catch((e: Error) => setError(e.message));
  }, [ws]);
  useEffect(loadHome, [loadHome]);

  const ready = !!home?.accepted;
  const reload = useCallback(() => {
    if (!ws || !ready) return;
    void loadBoard(ws, day, addDays(day, 1))
      .then((r) => {
        setAppts(r);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
    void loadBoardRequests(ws)
      .then(setRequests)
      .catch(() => setRequests([]));
  }, [ws, ready, day]);
  useEffect(reload, [reload]);

  // İstekler sayfasından "Başka saat öner": ?istek=<id>
  const reqParam = params.get('istek');
  useEffect(() => {
    if (!reqParam) return;
    const r = requests.find((x) => x.id === reqParam);
    if (!r) return;
    setTarget({ kind: 'propose', request: r });
    setDay(dayStart(new Date(r.starts_at)));
    setParams({}, { replace: true });
  }, [reqParam, requests, setParams]);

  const roomsOn = (home?.rooms ?? []).some((r) => r.active);
  const roomName = useCallback((id: string) => home?.rooms.find((r) => r.id === id)?.name, [home]);
  const expertIds = useMemo(() => (home?.experts ?? []).map((e) => e.id), [home]);
  const expertName = (id: string) => home?.experts.find((e) => e.id === id)?.name ?? 'Uzman';

  if (!ws) return null;
  if (!home) return <p className="muted">{error ?? 'Yükleniyor…'}</p>;
  if (!home.accepted) return <SecretaryTerms workspaceId={ws} onAccepted={loadHome} />;

  const isManager = home.role === 'manager';
  const expertPerms = (expertId: string) => {
    if (isManager) return {};
    const limits = home.experts.find((e) => e.id === expertId)?.limits ?? {};
    return { ...home.perms, ...Object.fromEntries(Object.entries(limits).filter(([, v]) => !v)) };
  };

  const columns =
    view === 'rooms' && roomsOn
      ? home.rooms.filter((r) => r.active).map((r) => ({ id: r.id, name: r.name, tone: '' }))
      : home.experts.map((e) => ({ id: e.id, name: e.name, tone: expertTone(expertIds, e.id) }));
  const shown = appts.filter((a) => a.status !== 'cancelled');
  const dayReqs = requests.filter(
    (r) => dayStart(new Date(r.starts_at)).getTime() === day.getTime(),
  );
  const inColumn = (colId: string, x: { expert_id: string; room_id: string | null }) =>
    view === 'rooms' && roomsOn ? x.room_id === colId : x.expert_id === colId;
  const top = (iso: string) => {
    const d = new Date(iso);
    return ((d.getHours() - START_H) * 60 + d.getMinutes()) * PX_PER_MIN;
  };
  const sel = appts.find((a) => a.id === selected) ?? null;
  const isToday = day.getTime() === dayStart(new Date()).getTime();
  const now = new Date();

  async function act(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) return setError(e.message);
    setError(null);
    reload();
  }

  return (
    <section className="stack wide">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <span className="muted">
            {day.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
          <h1 style={{ margin: 0 }}>Randevu panosu</h1>
        </div>
        <div className="row">
          <button type="button" className="secondary" onClick={() => setDay((d) => addDays(d, -1))}>
            ‹
          </button>
          <button
            type="button"
            className="secondary"
            disabled={isToday}
            onClick={() => setDay(dayStart(new Date()))}
          >
            Bugün
          </button>
          <button type="button" className="secondary" onClick={() => setDay((d) => addDays(d, 1))}>
            ›
          </button>
          <input
            type="date"
            aria-label="Gün"
            value={`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`}
            onChange={(e) => {
              const [y, m, d] = e.target.value.split('-').map(Number);
              if (y && m && d) setDay(new Date(y, m - 1, d));
            }}
          />
          {roomsOn && (
            <fieldset className="seg" aria-label="Görünüm">
              <button
                type="button"
                aria-pressed={view === 'experts'}
                onClick={() => setView('experts')}
              >
                Uzmanlar
              </button>
              <button
                type="button"
                aria-pressed={view === 'rooms'}
                onClick={() => setView('rooms')}
              >
                Odalar
              </button>
            </fieldset>
          )}
          {!target && (
            <button type="button" onClick={() => setTarget({ kind: 'new' })}>
              + Randevu ver
            </button>
          )}
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="board-layout">
        <div className="card board-grid-wrap">
          {columns.length === 0 ? (
            <p className="muted">
              {view === 'rooms'
                ? 'Henüz oda yok.'
                : 'Baktığınız uzman yok. Klinik yöneticisi sizi uzmanlara atayabilir.'}
            </p>
          ) : (
            <div
              className="board-grid"
              style={{ gridTemplateColumns: `52px repeat(${columns.length}, minmax(150px, 1fr))` }}
            >
              <span />
              {columns.map((c) => (
                <div key={c.id} className="board-head">
                  {view === 'experts' && <Avatar name={c.name} id={c.id} size="sm" />}
                  <b>{c.name}</b>
                </div>
              ))}
              <div className="board-hours" style={{ height: (END_H - START_H) * 60 * PX_PER_MIN }}>
                {HOURS.map((h) => (
                  <span key={h} style={{ height: 60 * PX_PER_MIN }}>
                    {String(h).padStart(2, '0')}:00
                  </span>
                ))}
              </div>
              {columns.map((c) => (
                <div
                  key={c.id}
                  className="board-col"
                  style={{
                    height: (END_H - START_H) * 60 * PX_PER_MIN,
                    backgroundSize: `100% ${60 * PX_PER_MIN}px`,
                  }}
                >
                  {isToday && now.getHours() >= START_H && now.getHours() < END_H && (
                    <div className="agenda-now" style={{ top: top(now.toISOString()) }} />
                  )}
                  {shown
                    .filter((a) => inColumn(c.id, a))
                    .map((a) => (
                      <button
                        type="button"
                        key={a.id}
                        className={`board-ev${a.id === selected ? ' on' : ''}${a.status !== 'scheduled' ? ' done' : ''}`}
                        style={{
                          top: top(a.starts_at),
                          height: Math.max(a.duration_min * PX_PER_MIN - 3, 26),
                          background:
                            a.id === selected ? undefined : expertTone(expertIds, a.expert_id),
                        }}
                        onClick={() => setSelected(a.id === selected ? null : a.id)}
                      >
                        <b>
                          {view === 'rooms' ? `${expertName(a.expert_id)} · ` : ''}
                          {a.client_name ?? 'Danışan'}
                        </b>
                        <span>
                          {hm(a.starts_at)} · {a.duration_min} dk
                          {a.status !== 'scheduled' ? ` · ${STATUS_LABEL[a.status]}` : ''}
                          {a.mode === 'in_person' ? ' · yüz yüze' : ''}
                        </span>
                      </button>
                    ))}
                  {dayReqs
                    .filter((r) => inColumn(c.id, r))
                    .map((r) => (
                      <div
                        key={r.id}
                        className="board-ev pending"
                        style={{
                          top: top(r.starts_at),
                          height: Math.max(r.duration_min * PX_PER_MIN - 3, 26),
                        }}
                      >
                        <b>{r.client_name ?? 'Danışan'}</b>
                        <span>
                          {r.requested_by === 'client'
                            ? 'Onay bekliyor'
                            : 'Önerildi, yanıt bekleniyor'}
                        </span>
                      </div>
                    ))}
                </div>
              ))}
            </div>
          )}
          <p className="muted" style={{ margin: '8px 0 0' }}>
            {START_H}:00–{END_H}:00 arası gösterilir. Kesikli kutular bekleyen istekler.
          </p>
        </div>

        <div className="stack">
          {target && (
            <BookPanel
              ws={ws}
              home={home}
              day={day}
              target={target}
              onDay={setDay}
              onCancel={() => setTarget(null)}
              onDone={(r) => {
                setTarget(null);
                reload();
                if (r.created && can(expertPerms(r.expertId), 'intake'))
                  setIntake({ id: r.created, name: r.clientName, when: fmtWhen(r.startsAt) });
              }}
            />
          )}
          {sel && !target && (
            <SelectedCard
              a={sel}
              home={home}
              roomsOn={roomsOn}
              roomName={roomName}
              expertName={expertName(sel.expert_id)}
              perms={expertPerms(sel.expert_id)}
              busy={busy}
              onMove={() => setTarget({ kind: 'move', appt: sel })}
              onAct={act}
            />
          )}
          <BoardRequests
            requests={requests}
            home={home}
            expertName={expertName}
            onPropose={(r) => setTarget({ kind: 'propose', request: r })}
            onChanged={reload}
            onAccepted={(id, r) => {
              if (can(expertPerms(r.expert_id), 'intake'))
                setIntake({ id, name: r.client_name ?? 'Danışan', when: fmtWhen(r.starts_at) });
            }}
          />
          <Availability ws={ws} home={home} expertPerms={expertPerms} />
        </div>
      </div>
      {intake && (
        <IntakeDialog
          appointmentId={intake.id}
          workspaceId={ws}
          clientName={intake.name}
          when={intake.when}
          forDesk
          onClose={() => {
            setIntake(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function SelectedCard({
  a,
  home,
  roomsOn,
  roomName,
  expertName,
  perms,
  busy,
  onMove,
  onAct,
}: {
  a: BoardAppt;
  home: BoardHome;
  roomsOn: boolean;
  roomName: (id: string) => string | undefined;
  expertName: string;
  perms: Record<string, boolean>;
  busy: boolean;
  onMove: () => void;
  onAct: (fn: string, args: Record<string, unknown>) => Promise<void>;
}) {
  const started = new Date(a.starts_at).getTime() <= Date.now();
  const open = a.status === 'scheduled';
  const needsRoom = roomsOn && (a.mode === 'in_person' || !!a.onsite);
  const activeRooms = home.rooms.filter((r) => r.active);
  const intake = INTAKE_LABEL[a.intake];
  return (
    <div className="card stack">
      <div className="row">
        <Avatar name={a.client_name ?? 'Danışan'} id={a.client_id} />
        <div className="grow">
          <strong style={{ fontSize: '1.1rem' }}>{a.client_name ?? 'Danışan'}</strong>
          <div className="muted">
            {hm(a.starts_at)} · {a.duration_min} dk · {expertName}
          </div>
          <div className="muted">{placeText(a, roomName, roomsOn)}</div>
        </div>
      </div>
      {a.phone && a.status === 'scheduled' && new Date(a.starts_at) > new Date() && (
        <ReminderButton a={a} />
      )}
      {a.phone ? (
        <a href={`tel:${a.phone.replace(/[^+0-9]/g, '')}`}>☎ {a.phone}</a>
      ) : (
        can(perms, 'phone') && <span className="muted">Telefon kayıtlı değil</span>
      )}
      <span>
        Görüşme öncesi form:{' '}
        <span className={`chip ${intake.tone}`}>{a.intake === 'none' ? 'Yok' : intake.text}</span>
      </span>
      {!open && <span className="chip grey">{STATUS_LABEL[a.status]}</span>}
      {open && (
        <div className="board-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onMove}>
            Ertele
          </button>
          {can(perms, 'cancel') && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`${a.client_name ?? 'Danışan'} randevusu iptal edilsin mi?`))
                  void onAct('cancel_appointment', { p_id: a.id, p_note: '' });
              }}
            >
              İptal et
            </button>
          )}
          <button
            type="button"
            className="secondary"
            disabled={busy || !started}
            title={started ? undefined : 'Görüşme saati gelince işaretlenir'}
            onClick={() => void onAct('close_appointment', { p_id: a.id, p_status: 'completed' })}
          >
            Geldi
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy || !started}
            title={started ? undefined : 'Görüşme saati gelince işaretlenir'}
            onClick={() => void onAct('close_appointment', { p_id: a.id, p_status: 'no_show' })}
          >
            Gelmedi
          </button>
        </div>
      )}
      {open && roomsOn && (
        <div className="stack tight">
          <span className="muted">Yer</span>
          <fieldset className="seg" aria-label="Görüşme türü">
            <button
              type="button"
              aria-pressed={a.mode === 'in_person'}
              disabled={busy}
              onClick={() =>
                void onAct('set_appointment_place', { p_id: a.id, p_mode: 'in_person' })
              }
            >
              Yüz yüze
            </button>
            <button
              type="button"
              aria-pressed={a.mode === 'online' && !!a.onsite}
              disabled={busy}
              onClick={() =>
                void onAct('set_appointment_place', {
                  p_id: a.id,
                  p_mode: 'online',
                  p_onsite: true,
                })
              }
            >
              Çevrim içi, klinikten
            </button>
            <button
              type="button"
              aria-pressed={a.mode === 'online' && !a.onsite}
              disabled={busy}
              onClick={() =>
                void onAct('set_appointment_place', {
                  p_id: a.id,
                  p_mode: 'online',
                  p_onsite: false,
                })
              }
            >
              Dışarıdan
            </button>
          </fieldset>
          {needsRoom && (
            <select
              aria-label="Oda"
              value={a.room_id ?? ''}
              disabled={busy}
              onChange={(e) =>
                void onAct('set_appointment_place', {
                  p_id: a.id,
                  p_mode: a.mode,
                  p_onsite: a.onsite,
                  p_room_id: e.target.value || null,
                })
              }
            >
              {!a.room_id && <option value="">Oda seçilmedi</option>}
              {activeRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <span className="muted">
        Randevuyu {a.created_by_name || 'bilinmeyen biri'} verdi · {fmtDate(a.created_at)}
        {a.updated_by_name && a.updated_at !== a.created_at
          ? ` · son değişiklik: ${a.updated_by_name}, ${fmtDate(a.updated_at)}`
          : ''}
      </span>
    </div>
  );
}

/** Yetkisi olan sekreter (ve yönetici) uzmanların uygun saatlerini düzenler. */
function Availability({
  ws,
  home,
  expertPerms,
}: {
  ws: string;
  home: BoardHome;
  expertPerms: (id: string) => Record<string, boolean>;
}) {
  const editable = home.experts.filter((e) => can(expertPerms(e.id), 'availability'));
  const [expert, setExpert] = useState(editable[0]?.id ?? '');
  if (!editable.length) return null;
  return (
    <details className="card">
      <summary>Uzmanların uygun saatleri</summary>
      <select aria-label="Uzman" value={expert} onChange={(e) => setExpert(e.target.value)}>
        {editable.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      {expert && <AvailabilityEditor key={expert} workspaceId={ws} expertId={expert} />}
      {expert && (
        <>
          <strong>İzin günleri</strong>
          <TimeOffEditor key={`off-${expert}`} workspaceId={ws} expertId={expert} />
        </>
      )}
    </details>
  );
}
