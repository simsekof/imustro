import type { InstrumentDefinition, Scores } from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ActivityList } from '../components/ActivityList';
import { AppointmentCard } from '../components/AppointmentCard';
import { ClientPrivacyCard } from '../components/ClientPrivacyCard';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { MessageThread } from '../components/MessageThread';
import { PastAppointments } from '../components/PastAppointments';
import { InviteAgainButton, PlaceholderEdit } from '../components/QuickAddClient';
import { TransferCard } from '../components/StaffExtras';
import { Avatar, Icon, IconBadge } from '../components/ui';
import { type ActivityItem, loadActivity } from '../lib/activity';
import { type Appt, fmtWhen, loadAppointments } from '../lib/appointments';
import { fmtDate } from '../lib/labels';
import { noteTargetIds } from '../lib/noteLogic';
import { chartGeometry, type Schedule } from '../lib/progress';
import { useNotesFor } from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';
import { ClientProgram } from './ClientProgram';
import { ExerciseLog } from './ExerciseLog';
import { MoodLog } from './MoodLog';

interface AssignmentRow {
  id: string;
  expert_id: string | null;
  schedule: Schedule;
  /** Sunucu hesaplar (danışanın gününe göre); ölçek bittiyse null. */
  next_due: string | null;
  done_count: number;
  status: 'active' | 'completed' | 'cancelled';
  show_scores: boolean;
  note: string;
  created_at: string;
  instrument_version: {
    id: string;
    version: number;
    instrument: { id: string; name: string; purpose: 'assessment' | 'exercise' } | null;
  } | null;
}

interface ResponseRow {
  id: string;
  instrument_id: string;
  instrument_version_id: string;
  assignment_id: string | null;
  scores: Scores;
  submitted_at: string;
}

interface InstrumentOption {
  versionId: string;
  instrumentId: string;
  name: string;
  library: boolean;
  bands: NonNullable<InstrumentDefinition['scoring']>['bands'];
}

const ASSIGNMENT_COLUMNS =
  'id, expert_id, schedule, next_due, done_count, status, show_scores, note, created_at, instrument_version:instrument_versions(id, version, instrument:instruments!instrument_versions_instrument_id_fkey(id, name, purpose))';

const STATUS_LABEL = { active: 'Sürüyor', completed: 'Tamamlandı', cancelled: 'İptal' } as const;

const scheduleText = (s: Schedule) =>
  s.type === 'once' ? 'Bir kez' : `${s.everyDays} günde bir, ${s.times} kez`;

/** Danışan ayrıntısı: ölçek atamaları ve gelişim. */
const TABS = [
  'ozet',
  'program',
  'olcekler',
  'odevler',
  'duygular',
  'randevular',
  'mesajlar',
] as const;
type Tab = (typeof TABS)[number];

/** Danışan sayfası: üstte kişi ve hızlı işlemler, altta sekmeler (adres #sekme ile açılır). */
export function ClientDetailPage() {
  const { id: clientId } = useParams();
  const { current, session } = useAuth();
  const wsId = current?.id ?? null;
  const me = session?.user.id ?? '';
  const navigate = useNavigate();
  const clinicMsg = useSetting('messages.enabled', { workspaceId: wsId });
  const myMsg = useSetting('messages.expert_open', { workspaceId: wsId, expertId: me });
  const messaging = !!clinicMsg && !!myMsg;
  const [name, setName] = useState('');
  const [appts, setAppts] = useState<Appt[]>([]);
  const [since, setSince] = useState<ActivityItem[]>([]);
  const [sinceDate, setSinceDate] = useState<Date | null>(null);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [exerciseAssignments, setExerciseAssignments] = useState<AssignmentRow[]>([]);
  const [responses, setResponses] = useState<ResponseRow[]>([]);
  const [instruments, setInstruments] = useState<InstrumentOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const raw = window.location.hash.slice(1);
    // Eski "#notlar" adresi: notlar artık Randevular'da, görüşmenin altında.
    const h = (raw === 'notlar' ? 'randevular' : raw) as Tab;
    return TABS.includes(h) ? h : 'ozet';
  });

  const load = useCallback(async () => {
    if (!wsId || !clientId) return;
    const [p, a, r] = await Promise.all([
      supabase.from('profiles').select('display_name').eq('id', clientId).maybeSingle(),
      supabase
        .from('assignments')
        .select(ASSIGNMENT_COLUMNS)
        .eq('workspace_id', wsId)
        .eq('client_id', clientId)
        .not('instrument_version_id', 'is', null)
        .order('created_at', { ascending: false }),
      supabase
        .from('assessment_responses')
        .select(
          'id, instrument_id, instrument_version_id, assignment_id, scores, submitted_at, instrument:instruments!inner(purpose)',
        )
        .eq('instrument.purpose', 'assessment')
        .eq('workspace_id', wsId)
        .eq('client_id', clientId)
        .order('submitted_at')
        .limit(500),
    ]);
    setError(p.error?.message ?? a.error?.message ?? r.error?.message ?? null);
    setName(p.data?.display_name ?? '');
    const all = (a.data ?? []) as unknown as AssignmentRow[];
    setAssignments(all.filter((x) => x.instrument_version?.instrument?.purpose !== 'exercise'));
    setExerciseAssignments(
      all.filter((x) => x.instrument_version?.instrument?.purpose === 'exercise'),
    );
    setResponses((r.data ?? []) as ResponseRow[]);
    // Randevular ve son görüşmeden bu yana gelenler.
    const ap = await loadAppointments({ workspaceId: wsId, clientId, limit: 100 }).catch(() => []);
    setAppts(ap);
    const lastDone = [...ap]
      .reverse()
      .find(
        (x) =>
          x.status === 'completed' ||
          (x.status === 'scheduled' && new Date(x.starts_at) < new Date()),
      );
    const from = lastDone ? new Date(lastDone.starts_at) : new Date(Date.now() - 30 * 86_400_000);
    setSinceDate(lastDone ? from : null);
    setSince(
      await loadActivity({ workspaceId: wsId, clientId, since: from, limit: 50 }).catch(() => []),
    );
  }, [wsId, clientId]);

  // Atanabilir ölçekler: kliniğin ve kütüphanenin yayındaki sürümleri (bantlar grafiğin ölçeği için).
  useEffect(() => {
    if (!wsId) return;
    void supabase
      .from('instrument_versions')
      .select(
        'id, definition, instrument:instruments!instrument_versions_instrument_id_fkey!inner(id, name, workspace_id, visibility, purpose)',
      )
      .eq('status', 'published')
      .or(`workspace_id.eq.${wsId},visibility.eq.library`, { referencedTable: 'instrument' })
      .eq('instrument.purpose', 'assessment')
      .is('instrument.archived_at', null)
      .then(({ data }) => {
        type Row = {
          id: string;
          definition: InstrumentDefinition;
          instrument: { id: string; name: string; workspace_id: string; visibility: string };
        };
        setInstruments(
          ((data ?? []) as unknown as Row[])
            .map((v) => ({
              versionId: v.id,
              instrumentId: v.instrument.id,
              name: v.instrument.name,
              library: v.instrument.workspace_id !== wsId,
              bands: v.definition.scoring?.bands,
            }))
            .sort((x, y) => x.name.localeCompare(y.name, 'tr')),
        );
      });
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  const byInstrument = useMemo(() => {
    const m = new Map<string, ResponseRow[]>();
    for (const r of responses) m.set(r.instrument_id, [...(m.get(r.instrument_id) ?? []), r]);
    return m;
  }, [responses]);

  const instrumentName = (instrumentId: string) =>
    instruments.find((i) => i.instrumentId === instrumentId)?.name ??
    assignments.find((a) => a.instrument_version?.instrument?.id === instrumentId)
      ?.instrument_version?.instrument?.name ??
    'Ölçek';

  // Bitmemiş görüşmeler; bitenler aşağıda "Geçmiş görüşmeler"de, notlarıyla.
  const upcoming = appts.filter(
    (a) => new Date(a.starts_at).getTime() + a.duration_min * 60_000 > Date.now(),
  );
  // Yaklaşanların notları tek sorguda, yalnız Randevular sekmesi açıkken.
  const upcomingNotes = useNotesFor(tab === 'randevular' ? noteTargetIds(upcoming, me) : []);
  const nextAppt = appts.find(
    (a) => a.status === 'scheduled' && new Date(a.starts_at).getTime() > Date.now() - 3_600_000,
  );
  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: 'ozet', label: 'Özet', show: true },
    { key: 'program', label: 'Program', show: true },
    { key: 'olcekler', label: 'Ölçekler', show: true },
    { key: 'odevler', label: 'Ödevler', show: true },
    { key: 'duygular', label: 'Duygular', show: true },
    { key: 'randevular', label: 'Randevular', show: true },
    { key: 'mesajlar', label: 'Mesajlar', show: messaging },
  ];
  const go = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, '', `#${t}`);
  };

  const progress = (
    <ErrorBoundary>
      {byInstrument.size === 0 ? (
        <p className="muted">Henüz doldurulmuş ölçek yok.</p>
      ) : (
        [...byInstrument.entries()].map(([instId, rows]) => (
          <ProgressBlock
            key={instId}
            name={instrumentName(instId)}
            rows={rows}
            bands={instruments.find((i) => i.instrumentId === instId)?.bands}
          />
        ))
      )}
    </ErrorBoundary>
  );
  const due = assignments
    .filter((a) => a.status === 'active' && a.next_due)
    .sort((a, b) => (a.next_due ?? '').localeCompare(b.next_due ?? ''));

  return (
    <section className="stack wide" style={{ gap: 20 }}>
      <p style={{ margin: 0 }}>
        <Link to="/danisanlar">← Danışanlar</Link>
      </p>
      <div className="page-head">
        <div className="row" style={{ gap: 14, flexWrap: 'nowrap' }}>
          <Avatar name={name || 'Danışan'} id={clientId} size="lg" />
          <div>
            <h1>{name || 'Danışan'}</h1>
            <span className="muted">
              {nextAppt
                ? `Sıradaki görüşme: ${fmtWhen(nextAppt.starts_at)} · ${nextAppt.duration_min} dk`
                : 'Planlı görüşme yok'}
            </span>
            {wsId && clientId && <ClientPhone workspaceId={wsId} clientId={clientId} />}
          </div>
        </div>
        <div className="row">
          {messaging && (
            <button type="button" className="secondary" onClick={() => go('mesajlar')}>
              Mesaj yaz
            </button>
          )}
          <button type="button" className="secondary" onClick={() => go('olcekler')}>
            Ölçek ata
          </button>
          <button type="button" onClick={() => navigate(`/takvim?danisan=${clientId}`)}>
            Randevu ver
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="page-tabs" role="tablist" aria-label="Danışan bölümleri">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => go(t.key)}
            >
              {t.label}
            </button>
          ))}
      </div>

      {wsId && clientId && tab === 'ozet' && (
        <div className="grid-2">
          <div className="stack" style={{ gap: 22 }}>
            <div className="card">
              <div className="card-head">
                <h2>Gelişim</h2>
              </div>
              {progress}
            </div>
            <div className="card">
              <div className="card-head">
                <h2>
                  {sinceDate
                    ? `Son görüşmeden (${fmtDate(sinceDate.toISOString())}) beri`
                    : 'Son 30 günde gelenler'}
                </h2>
              </div>
              <ErrorBoundary>
                <ActivityList items={since} showClient={false} />
              </ErrorBoundary>
            </div>
          </div>
          <div className="stack" style={{ gap: 22 }}>
            <ErrorBoundary label="Program">
              <ClientProgram workspaceId={wsId} clientId={clientId} />
            </ErrorBoundary>
            <ErrorBoundary label="Onaylar">
              <ClientPrivacyCard workspaceId={wsId} clientId={clientId} />
            </ErrorBoundary>
            <PendingInvite
              workspaceId={wsId}
              clientId={clientId}
              name={name}
              onRenamed={setName}
              onDeleted={() => navigate('/danisanlar')}
            />
            <TransferCard
              workspaceId={wsId}
              clientId={clientId}
              me={me}
              onDone={() => void load()}
            />
            <div className="card">
              <div className="card-head">
                <h2>Sıradaki ölçümler</h2>
              </div>
              {due.length === 0 && <p className="muted">Planlı ölçüm yok.</p>}
              {due.map((a) => (
                <div className="prow" key={a.id}>
                  <IconBadge name="chart" tone="#dbe7f8" />
                  <div>
                    <b>{a.instrument_version?.instrument?.name ?? 'Ölçek'}</b>
                    <span className="muted">
                      {fmtDate(a.next_due)} · {a.done_count + 1}. ölçüm
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {wsId && clientId && tab === 'program' && (
        <ErrorBoundary label="Program">
          <ClientProgram workspaceId={wsId} clientId={clientId} />
        </ErrorBoundary>
      )}

      {tab === 'olcekler' && (
        <>
          <fieldset className="card stack">
            <legend>Gelişim</legend>
            {progress}
          </fieldset>
          {wsId && clientId && (
            <ErrorBoundary label="Ölçek ata">
              <AssignForm
                workspaceId={wsId}
                clientId={clientId}
                instruments={instruments}
                onCreated={load}
              />
            </ErrorBoundary>
          )}
          <fieldset className="card stack">
            <legend>Ölçek atamaları</legend>
            {assignments.length === 0 ? (
              <p className="muted">Bu danışana henüz ölçek atanmadı.</p>
            ) : (
              <AssignmentTable rows={assignments} onChanged={load} />
            )}
          </fieldset>
        </>
      )}

      {wsId && clientId && tab === 'odevler' && (
        <ErrorBoundary label="Egzersizler">
          <ExerciseLog
            workspaceId={wsId}
            clientId={clientId}
            assignments={exerciseAssignments}
            onChanged={load}
          />
        </ErrorBoundary>
      )}

      {wsId && clientId && tab === 'duygular' && (
        <>
          <ErrorBoundary label="Duygu notları">
            <MoodLog workspaceId={wsId} clientId={clientId} />
          </ErrorBoundary>
          <p className="privacy-note">
            <Icon name="lock" />
            Yalnız danışanın seninle paylaştıkları görünür. Paylaşılan notları yalnız danışanın
            kendi uzmanı okur; klinik yöneticisi göremez.
          </p>
        </>
      )}

      {wsId && clientId && tab === 'randevular' && (
        <fieldset className="card stack">
          <legend>Yaklaşan görüşmeler</legend>
          {upcoming.length === 0 && <p className="muted">Yaklaşan randevu yok.</p>}
          {upcoming
            .filter(
              (a) => upcomingNotes.has(a.id) || a.expert_id !== me || a.status === 'cancelled',
            )
            .map((a) => (
              <AppointmentCard
                key={a.id}
                a={a}
                me={me}
                showClient={false}
                withNote
                sessionNote={upcomingNotes.notes.get(a.id) ?? null}
                onChanged={load}
                onMove={(x) => navigate(`/takvim?ertele=${x.id}`)}
              />
            ))}
          <div className="row">
            <button type="button" onClick={() => navigate(`/takvim?danisan=${clientId}`)}>
              Ajandada randevu ver
            </button>
          </div>
        </fieldset>
      )}
      {wsId && clientId && me && tab === 'randevular' && (
        <ErrorBoundary label="Geçmiş görüşmeler">
          <PastAppointments me={me} appts={appts} onChanged={load} />
        </ErrorBoundary>
      )}

      {wsId && clientId && me && messaging && tab === 'mesajlar' && (
        <fieldset className="card stack" id="mesajlar">
          <legend>Mesajlar</legend>
          <ErrorBoundary>
            <MessageThread workspaceId={wsId} clientId={clientId} me={me} />
          </ErrorBoundary>
        </fieldset>
      )}
    </section>
  );
}

function ProgressBlock({
  name,
  rows,
  bands,
}: {
  name: string;
  rows: ResponseRow[];
  bands: InstrumentOption['bands'];
}) {
  const points = rows
    .filter((r) => typeof r.scores.total === 'number')
    .map((r) => ({ at: r.submitted_at, value: r.scores.total as number }));
  const totalBands = (bands ?? []).filter((b) => b.scale === 'total');
  const yRange = totalBands.length
    ? {
        min: Math.min(...totalBands.map((b) => b.min)),
        max: Math.max(...totalBands.map((b) => b.max)),
      }
    : undefined;
  const box = { width: 560, height: 180, pad: 24 };
  const g = chartGeometry(points, box, yRange);
  const last = rows[rows.length - 1];
  const lastBand = last?.scores.bands.total;
  return (
    <div className="stack progress-block">
      <div className="row">
        <strong>{name}</strong>
        <span className="muted">
          {rows.length} ölçüm · son: {fmtDate(last?.submitted_at)} · puan{' '}
          {last?.scores.total ?? '—'}
          {lastBand && ` (${lastBand.label})`}
        </span>
      </div>
      {g && (
        <svg
          viewBox={`0 0 ${box.width} ${box.height}`}
          className="chart"
          role="img"
          aria-label={`${name} toplam puanının zaman içindeki değişimi`}
        >
          <line x1={box.pad} x2={box.width - box.pad} y1={box.pad} y2={box.pad} className="grid" />
          <line
            x1={box.pad}
            x2={box.width - box.pad}
            y1={box.height - box.pad}
            y2={box.height - box.pad}
            className="grid"
          />
          <text x={4} y={box.pad + 4} className="axis">
            {g.yMax}
          </text>
          <text x={4} y={box.height - box.pad + 4} className="axis">
            {g.yMin}
          </text>
          <path d={g.path} className="line" />
          {g.dots.map((d) => (
            <g key={d.at}>
              <circle cx={d.x} cy={d.y} r={4} className="dot" />
              <text x={d.x} y={d.y - 9} textAnchor="middle" className="label">
                {d.value}
              </text>
              <title>
                {fmtDate(d.at)}: {d.value}
              </title>
            </g>
          ))}
        </svg>
      )}
      <table className="table">
        <thead>
          <tr>
            <th>Tarih</th>
            <th>Toplam</th>
            <th>Alt ölçekler</th>
            <th>Yorum</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.id}>
              <td>{fmtDate(r.submitted_at)}</td>
              <td>{r.scores.total ?? '—'}</td>
              <td>
                {Object.entries(r.scores.subscales)
                  .map(([k, v]) => `${k}: ${v ?? '—'}`)
                  .join(' · ') || '—'}
              </td>
              <td>
                {Object.values(r.scores.bands)
                  .map((b) => b.label)
                  .join(' · ') || '—'}
              </td>
              <td>
                <Link to={`yanit/${r.id}`}>Yanıtlar</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AssignForm({
  workspaceId,
  clientId,
  instruments,
  onCreated,
}: {
  workspaceId: string;
  clientId: string;
  instruments: InstrumentOption[];
  onCreated: () => void;
}) {
  const { session, roles } = useAuth();
  const me = session?.user.id ?? null;
  const isManager = roles.includes('owner') || roles.includes('admin');
  const [experts, setExperts] = useState<{ id: string; name: string }[]>([]);
  // Uzman kendi adına atar; uzman olmayan yönetici sorumlu uzmanı listeden seçer.
  const [expertId, setExpertId] = useState<string>(roles.includes('expert') ? (me ?? '') : '');
  const showDefault = useSetting('assessments.show_scores_to_client', {
    workspaceId,
    expertId: expertId || null,
  });
  const [versionId, setVersionId] = useState('');
  const [recurring, setRecurring] = useState(false);
  const [everyDays, setEveryDays] = useState('14');
  const [times, setTimes] = useState('6');
  const [showScores, setShowScores] = useState(false);
  const [touchedShow, setTouchedShow] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Uzman listesi yalnız yöneticiye gerekir (uzman kendi adına atar).
  useEffect(() => {
    if (!isManager) return;
    void supabase.rpc('team_overview', { p_workspace_id: workspaceId }).then(({ data }) => {
      const list = (
        (data ?? []) as { user_id: string; display_name: string; role: string; status: string }[]
      )
        .filter((m) => m.role === 'expert' && m.status === 'active')
        .map((m) => ({ id: m.user_id, name: m.display_name }));
      setExperts(list);
    });
  }, [isManager, workspaceId]);

  useEffect(() => {
    if (!touchedShow && showDefault !== undefined) setShowScores(showDefault);
  }, [showDefault, touchedShow]);

  async function assign() {
    if (!versionId) return setMsg({ kind: 'error', text: 'Bir ölçek seçin.' });
    const ed = Number(everyDays);
    const tm = Number(times);
    if (
      recurring &&
      (!Number.isInteger(ed) || ed < 1 || ed > 90 || !Number.isInteger(tm) || tm < 1 || tm > 52)
    )
      return setMsg({ kind: 'error', text: 'Aralık 1–90 gün, tekrar 1–52 olmalı.' });
    setBusy(true);
    const { error } = await supabase.from('assignments').insert({
      workspace_id: workspaceId,
      client_id: clientId,
      expert_id: expertId || null,
      instrument_version_id: versionId,
      schedule: recurring ? { type: 'recurring', everyDays: ed, times: tm } : { type: 'once' },
      show_scores: showScores,
      note: note.trim(),
      created_by: me,
    });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Atanamadı: ${error.message}` });
    setMsg({ kind: 'ok', text: 'Atandı. Danışan uygulamada ölçeği görecek.' });
    setNote('');
    onCreated();
  }

  return (
    <fieldset className="card stack">
      <legend>Ölçek ata</legend>
      <div className="row">
        <label>
          Ölçek
          <select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            <option value="">Seçin…</option>
            {instruments.map((i) => (
              <option key={i.versionId} value={i.versionId}>
                {i.name}
                {i.library ? ' (kütüphane)' : ''}
              </option>
            ))}
          </select>
        </label>
        {isManager && (
          <label>
            Sorumlu uzman
            <select value={expertId} onChange={(e) => setExpertId(e.target.value)}>
              <option value="">—</option>
              {experts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <label className="check">
          <input type="radio" checked={!recurring} onChange={() => setRecurring(false)} />
          Bir kez
        </label>
        <label className="check">
          <input type="radio" checked={recurring} onChange={() => setRecurring(true)} />
          Tekrarlı
        </label>
        {recurring && (
          <>
            <input
              className="narrow"
              inputMode="numeric"
              value={everyDays}
              aria-label="Kaç günde bir"
              onChange={(e) => setEveryDays(e.target.value)}
            />
            <span>günde bir,</span>
            <input
              className="narrow"
              inputMode="numeric"
              value={times}
              aria-label="Kaç kez"
              onChange={(e) => setTimes(e.target.value)}
            />
            <span>kez</span>
          </>
        )}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={showScores}
          onChange={(e) => {
            setTouchedShow(true);
            setShowScores(e.target.checked);
          }}
        />
        Puanı ve yorumu danışana göster
      </label>
      <label>
        Danışana not (isteğe bağlı)
        <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void assign()}>
          Ata
        </button>
        {msg && <span className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</span>}
      </div>
    </fieldset>
  );
}

function AssignmentTable({ rows, onChanged }: { rows: AssignmentRow[]; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  async function update(id: string, patch: Partial<Pick<AssignmentRow, 'status' | 'show_scores'>>) {
    const { error: e } = await supabase.from('assignments').update(patch).eq('id', id);
    setError(e?.message ?? null);
    onChanged();
  }
  return (
    <>
      {error && <p className="error">{error}</p>}
      <table className="table">
        <thead>
          <tr>
            <th>Ölçek</th>
            <th>Plan</th>
            <th>Yapılan</th>
            <th>Sıradaki</th>
            <th>Puan danışana</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const done = a.done_count;
            const due = a.status === 'active' ? a.next_due : null;
            return (
              <tr key={a.id} className={a.status === 'cancelled' ? 'muted' : ''}>
                <td>
                  {a.instrument_version?.instrument?.name ?? 'Ölçek'}
                  <small className="muted"> · s{a.instrument_version?.version}</small>
                  <br />
                  <small className="muted">
                    {STATUS_LABEL[a.status]} · {fmtDate(a.created_at)}
                  </small>
                </td>
                <td>{scheduleText(a.schedule)}</td>
                <td>{done}</td>
                <td>{due ? fmtDate(`${due}T12:00:00`) : '—'}</td>
                <td>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={a.show_scores}
                      onChange={(e) => void update(a.id, { show_scores: e.target.checked })}
                    />
                    {a.show_scores ? 'Görünür' : 'Gizli'}
                  </label>
                </td>
                <td>
                  {a.status === 'active' && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => void update(a.id, { status: 'cancelled' })}
                    >
                      İptal et
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** Danışanın telefonu (ayrı tablo; danışan kendisi, uzmanı, yönetici ve yetkili sekreter). */
function ClientPhone({ workspaceId, clientId }: { workspaceId: string; clientId: string }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void supabase
      .from('client_contacts')
      .select('phone')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .maybeSingle()
      .then(({ data }) => setPhone((data as { phone: string } | null)?.phone ?? null));
  }, [workspaceId, clientId]);
  async function save() {
    const { error: e } = await supabase.rpc('set_client_phone', {
      p_workspace_id: workspaceId,
      p_client_id: clientId,
      p_phone: edit ?? '',
    });
    if (e) return setError(e.message);
    setPhone(edit?.trim() || null);
    setEdit(null);
    setError(null);
  }
  if (edit !== null)
    return (
      <div className="row">
        <input
          value={edit}
          inputMode="tel"
          maxLength={24}
          aria-label="Telefon"
          placeholder="+90 5xx xxx xx xx"
          onChange={(e) => setEdit(e.target.value)}
        />
        <button type="button" onClick={() => void save()}>
          Kaydet
        </button>
        <button type="button" className="link" onClick={() => setEdit(null)}>
          Vazgeç
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    );
  return (
    <div className="muted">
      {phone ? <a href={`tel:${phone.replace(/[^+0-9]/g, '')}`}>☎ {phone}</a> : 'Telefon yok'}{' '}
      <button type="button" className="link" onClick={() => setEdit(phone ?? '')}>
        {phone ? 'Düzelt' : 'Ekle'}
      </button>
    </div>
  );
}

/** Hesapsız kayıt: danışan uygulamaya henüz katılmadı; davet yeniden gönderilebilir. */
function PendingInvite({
  workspaceId,
  clientId,
  name,
  onRenamed,
  onDeleted,
}: {
  workspaceId: string;
  clientId: string;
  name: string;
  onRenamed: (name: string) => void;
  onDeleted: () => void;
}) {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    void supabase
      .from('placeholder_clients')
      .select('user_id')
      .eq('user_id', clientId)
      .maybeSingle()
      .then(({ data }) => setPending(!!data));
  }, [clientId]);
  if (!pending) return null;
  return (
    <div className="row warn-box">
      <span className="grow">
        Danışan uygulamaya henüz katılmadı. Randevu verebilirsiniz; kişiye özel kodu girince kayıt
        kendi hesabına geçer.
      </span>
      <InviteAgainButton workspaceId={workspaceId} clientId={clientId} />
      <PlaceholderEdit
        workspaceId={workspaceId}
        clientId={clientId}
        name={name}
        onRenamed={onRenamed}
        onDeleted={() => window.setTimeout(onDeleted, 1200)}
      />
    </div>
  );
}
