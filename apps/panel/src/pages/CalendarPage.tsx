import {
  type AvailRow,
  dayKey,
  dayLoad,
  type FreeRange,
  freeRanges,
  nextDays,
  weekStart,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AppointmentCard } from '../components/AppointmentCard';
import {
  bookSeries,
  type Repeat,
  SeriesFields,
  type SeriesItem,
  SeriesPreview,
} from '../components/ApptExtras';
import { AvailabilityEditor } from '../components/AvailabilityEditor';
import { IntakeDialog } from '../components/IntakeDialog';
import { PublicRequests } from '../components/PublicRequests';
import { RequestList } from '../components/RequestList';
import { TimeOffEditor } from '../components/TimeOffEditor';
import { WeekAgenda } from '../components/WeekAgenda';
import { APPT_COLUMNS, type Appt, fmtWhen, loadAppointments } from '../lib/appointments';
import { type HoursRow, loadClinicHours } from '../lib/clinicHours';
import { type ApptRequest, REQUEST_COLUMNS } from '../lib/intake';
import { noteTargetIds } from '../lib/noteLogic';
import { loadNotedIds, useNotesFor } from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { useMyClients } from '../lib/useMyClients';
import { useSetting } from '../lib/useSetting';

const NONE: readonly number[] = [];

/**
 * Ajandam: haftalık 7 sütun, doluluk, saat çizelgesi. Randevu verme ve
 * erteleme aynı çizelgede: boş (kesikli) yere tıklanınca randevu oturur.
 */
export function CalendarPage() {
  const { current, session, roles } = useAuth();
  const ws = current?.id ?? null;
  const me = session?.user.id ?? '';
  const manager = roles.includes('owner') || roles.includes('admin');
  const [params, setParams] = useSearchParams();
  const clients = useMyClients(ws);
  const durations = useSetting('sessions.durations', { workspaceId: ws, expertId: me }) ?? NONE;

  const [start, setStart] = useState(() => weekStart(new Date()));
  const [appts, setAppts] = useState<Appt[]>([]);
  const [avail, setAvail] = useState<AvailRow[]>([]);
  const [clinicHours, setClinicHours] = useState<HoursRow[]>([]);
  const [open, setOpen] = useState<Appt | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Randevu verme / erteleme durumu
  const [booking, setBooking] = useState(!!params.get('danisan'));
  const [client, setClient] = useState(params.get('danisan') ?? '');
  const [move, setMove] = useState<Appt | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [repeat, setRepeat] = useState<Repeat>({ every: 0, count: 6 });
  const [summary, setSummary] = useState<string | null>(null);
  const [preview, setPreview] = useState<SeriesItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  // Danışanın isteğine başka saat önerme: ?istek=<istek>
  const [proposal, setProposal] = useState<ApptRequest | null>(null);
  const [intake, setIntake] = useState<{ id: string; name: string; when: string } | null>(null);
  const [reqKey, setReqKey] = useState(0);
  // Yer ve oda (klinikte oda yoksa sorulmaz).
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([]);
  const [place, setPlace] = useState<'in_person' | 'online_clinic' | 'online_out'>('online_clinic');
  const [room, setRoom] = useState('');
  useEffect(() => {
    if (!ws || !me) return;
    void supabase
      .from('rooms')
      .select('id, name')
      .eq('workspace_id', ws)
      .eq('active', true)
      .order('sort')
      .then(({ data }) => setRooms((data ?? []) as { id: string; name: string }[]));
    void supabase
      .from('expert_room_prefs')
      .select('online_onsite')
      .eq('workspace_id', ws)
      .eq('expert_id', me)
      .maybeSingle()
      .then(({ data }) => {
        if (data && !(data as { online_onsite: boolean }).online_onsite) setPlace('online_out');
      });
  }, [ws, me]);
  const roomsOn = rooms.length > 0;
  const placeMode = place === 'in_person' ? 'in_person' : 'online';
  const placeOnsite = place !== 'online_out';
  const series = !move && !proposal && repeat.every > 0;
  // Seçim değişince önizleme yeniden alınmalı.
  // biome-ignore lint/correctness/useExhaustiveDependencies: değişince sıfırlanır
  useEffect(() => {
    setPreview(null);
  }, [picked, repeat, client, duration, place, room]);
  const reqParam = params.get('istek');
  useEffect(() => {
    if (!reqParam) return;
    void supabase
      .from('appointment_requests')
      .select(REQUEST_COLUMNS)
      .eq('id', reqParam)
      .maybeSingle()
      .then(({ data }) => {
        const r = data as unknown as ApptRequest | null;
        if (!r) return;
        setProposal(r);
        setStart(weekStart(new Date(r.starts_at)));
      });
  }, [reqParam]);

  // Danışan sayfasından "Ertele": ?ertele=<randevu>
  const moveParam = params.get('ertele');
  useEffect(() => {
    if (!moveParam) return;
    void supabase
      .from('appointments')
      .select(APPT_COLUMNS)
      .eq('id', moveParam)
      .maybeSingle()
      .then(({ data }) => {
        const a = data as unknown as Appt | null;
        if (!a) return;
        setMove(a);
        setStart(weekStart(new Date(a.starts_at)));
      });
  }, [moveParam]);

  const days = useMemo(() => nextDays(start, 7), [start]);
  const loads = useMemo(() => days.map((d) => dayLoad(d, appts, avail)), [days, appts, avail]);

  const load = useCallback(async () => {
    if (!ws || !me) return;
    try {
      const to = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      setAppts(
        await loadAppointments({ workspaceId: ws, expertId: me, from: start, to, limit: 300 }),
      );
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [ws, me, start]);
  useEffect(() => {
    void load();
  }, [load]);

  // Notu olan görüşmeler (yalnız kendi notların; gövde değil yalnız var/yok için tek sorgu).
  const [noted, setNoted] = useState<Set<string>>(new Set());
  useEffect(() => {
    const ids = noteTargetIds(appts, me);
    if (!ids.length) return setNoted(new Set());
    void loadNotedIds(ids).then(setNoted);
  }, [appts, me]);
  const onNoteChanged = (id: string, has: boolean) =>
    setNoted((s) => {
      const n = new Set(s);
      if (has) n.add(id);
      else n.delete(id);
      return n;
    });

  const loadAvail = useCallback(() => {
    if (!ws || !me) return;
    void supabase
      .from('expert_availability')
      .select('weekday, start_time, end_time')
      .eq('workspace_id', ws)
      .eq('expert_id', me)
      .then(({ data }) =>
        setAvail(
          ((data ?? []) as { weekday: number; start_time: string; end_time: string }[]).map(
            (r) => ({
              weekday: r.weekday,
              start: r.start_time.slice(0, 5),
              end: r.end_time.slice(0, 5),
            }),
          ),
        ),
      );
  }, [ws, me]);
  useEffect(loadAvail, [loadAvail]);
  useEffect(() => {
    if (ws) void loadClinicHours(ws).then(setClinicHours);
  }, [ws]);

  useEffect(() => {
    if (duration === null && durations.length) setDuration(durations[durations.length - 1] ?? null);
  }, [durations, duration]);

  const dur = move?.duration_min ?? proposal?.duration_min ?? duration;
  const active = booking || !!move || !!proposal;
  // Haftanın boş başlangıç saatleri: hafta/süre değişince tek istek.
  useEffect(() => {
    setPicked(null);
    if (!active || !ws || !me || !dur) return setSlots([]);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const from = start < today ? today : start;
    const n = 7 - Math.round((from.getTime() - start.getTime()) / 86_400_000);
    if (n <= 0) return setSlots([]);
    const ymd = `${from.getFullYear()}-${from.getMonth() + 1}-${from.getDate()}`;
    void supabase
      .rpc('available_slots', {
        p_expert_id: me,
        p_workspace_id: ws,
        p_duration: dur,
        p_from: ymd,
        p_days: n,
        p_any: true,
        ...(move ? { p_except: move.id } : {}),
        // Ertelemede ve öneride randevunun/isteğin kendi türü: klinik saatleri doğru uygulanır.
        ...(move
          ? { p_mode: move.mode, p_onsite: move.onsite }
          : proposal
            ? { p_mode: proposal.mode, p_onsite: proposal.onsite }
            : booking
              ? { p_mode: placeMode, p_onsite: roomsOn ? placeOnsite : null }
              : {}),
      })
      .then(({ data, error }) => {
        if (error) setError(error.message);
        setSlots((data ?? []) as string[]);
      });
  }, [active, ws, me, dur, start, move, roomsOn, booking, proposal, placeMode, placeOnsite]);

  const free = useMemo(() => {
    if (!active || !dur) return undefined;
    const m = new Map<string, FreeRange[]>();
    for (const d of days) {
      const k = dayKey(d);
      m.set(
        k,
        freeRanges(
          slots.filter((s) => dayKey(s) === k),
          dur,
        ),
      );
    }
    return m;
  }, [active, dur, slots, days]);

  function stop() {
    setBooking(false);
    setMove(null);
    setProposal(null);
    setPicked(null);
    setNote('');
    if (params.get('danisan') || params.get('ertele') || params.get('istek')) setParams({});
  }

  async function save() {
    if (!ws || !picked || !dur) return;
    setBusy(true);
    setSummary(null);
    if (series) {
      const r = await bookSeries({
        dryRun: !preview,
        ws,
        clientId: client,
        first: picked,
        duration: dur,
        repeat,
        mode: placeMode,
        onsite: roomsOn ? placeOnsite : null,
        roomId: roomsOn && placeOnsite && room ? room : null,
        note: note.trim(),
      });
      setBusy(false);
      if (r.error) return setError(r.error);
      if (!preview) return setPreview(r.items);
      setPreview(null);
      setSummary(r.summary);
      if (r.firstId) setIntake({ id: r.firstId, name: clientName, when: fmtWhen(picked) });
      stop();
      setOpen(null);
      setReqKey((k) => k + 1);
      void load();
      return;
    }
    const { data, error } = proposal
      ? await supabase.rpc('propose_other_time', {
          p_id: proposal.id,
          p_starts_at: picked,
          p_note: note.trim(),
        })
      : move
        ? await supabase.rpc('reschedule_appointment', {
            p_id: move.id,
            p_starts_at: picked,
            p_note: note.trim(),
          })
        : await supabase.rpc('book_appointment', {
            p_workspace_id: ws,
            p_client_id: client,
            p_starts_at: picked,
            p_duration: dur,
            p_note: note.trim(),
            p_mode: placeMode,
            p_onsite: roomsOn ? placeOnsite : null,
            p_room_id: roomsOn && placeOnsite && room ? room : null,
          });
    setBusy(false);
    if (error) return setError(error.message);
    if (!move && !proposal && data)
      setIntake({ id: data as string, name: clientName, when: fmtWhen(picked) });
    stop();
    setOpen(null);
    setReqKey((k) => k + 1);
    void load();
  }

  const clientName =
    move?.client?.display_name ??
    proposal?.client?.display_name ??
    clients.find((c) => c.id === client)?.name ??
    'Danışan seçilmedi';
  const shift = (n: number) =>
    setStart((s) => new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7 * n));
  const thisWeek = start.getTime() === weekStart(new Date()).getTime();
  const label = `${days[0]?.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} – ${days[6]?.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}`;

  if (!ws) return null;
  return (
    <section className="stack wide">
      <div className="stack tight">
        <div>
          <span className="muted">{label}</span>
          <h1 style={{ margin: 0 }}>Ajandam</h1>
        </div>
        <div className="row">
          <button type="button" className="secondary" disabled={thisWeek} onClick={() => shift(-1)}>
            ‹
          </button>
          <button
            type="button"
            className="secondary"
            disabled={thisWeek}
            onClick={() => setStart(weekStart(new Date()))}
          >
            Bu hafta
          </button>
          <button type="button" className="secondary" onClick={() => shift(1)}>
            ›
          </button>
          {!active && (
            <button type="button" onClick={() => setBooking(true)}>
              + Randevu ver
            </button>
          )}
        </div>
      </div>

      {summary && <p className="card muted">{summary}</p>}
      {active && (
        <div className="card stack book-card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>
              {proposal
                ? `${clientName} için başka saat öner (istediği: ${fmtWhen(proposal.starts_at)})`
                : move
                  ? `${clientName} · randevuyu ertele`
                  : 'Danışanı ve görüşme süresini seçtikten sonra takvimde istediğiniz saati seçin.'}
            </strong>
            <button type="button" className="secondary" onClick={stop}>
              Vazgeç
            </button>
          </div>
          {!move && !proposal && (
            <div className="row">
              <select
                id="randevu-danisan"
                aria-label="Danışan"
                value={client}
                onChange={(e) => setClient(e.target.value)}
              >
                <option value="">Danışan seçin…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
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
          )}
          {!move && !proposal && (
            <div className="row">
              <fieldset className="seg" aria-label="Görüşme türü">
                <button
                  type="button"
                  aria-pressed={place === 'in_person'}
                  onClick={() => setPlace('in_person')}
                >
                  Yüz yüze
                </button>
                <button
                  type="button"
                  aria-pressed={place !== 'in_person'}
                  onClick={() => setPlace(place === 'in_person' ? 'online_clinic' : place)}
                >
                  Çevrim içi
                </button>
              </fieldset>
              {roomsOn && place !== 'in_person' && (
                <fieldset className="seg" aria-label="Nereden bağlanacaksın">
                  <button
                    type="button"
                    aria-pressed={place === 'online_clinic'}
                    onClick={() => setPlace('online_clinic')}
                  >
                    Klinikten
                  </button>
                  <button
                    type="button"
                    aria-pressed={place === 'online_out'}
                    onClick={() => setPlace('online_out')}
                  >
                    Dışarıdan
                  </button>
                </fieldset>
              )}
              {roomsOn && placeOnsite && (
                <select aria-label="Oda" value={room} onChange={(e) => setRoom(e.target.value)}>
                  <option value="">Oda: otomatik (boş olan)</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {!move && !proposal && <SeriesFields value={repeat} onChange={setRepeat} />}
          {series && preview && <SeriesPreview items={preview} />}
          <p className="muted" style={{ margin: 0 }}>
            Gri olanlar diğer görüşmeler, kesikli alanlar boş saatler
            {roomsOn && placeOnsite && !move && !proposal ? ' (yalnız boş oda olan saatler)' : ''}.
          </p>
          <input
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Kısa not / gerekçe (isteğe bağlı, danışan görür)"
          />
          {!move && !proposal && !client ? (
            // Danışan seçilmeden randevu verilemez: düğme listeye götürür.
            <button
              type="button"
              className="secondary"
              onClick={() => {
                const el = document.getElementById('randevu-danisan');
                el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                el?.focus();
              }}
            >
              Önce danışan seç
            </button>
          ) : (
            <button type="button" disabled={busy || !picked} onClick={() => void save()}>
              {picked
                ? series
                  ? preview
                    ? 'Seriyi onayla ve ver'
                    : 'Tarihleri göster'
                  : `${new Date(picked).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })} ${new Date(picked).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} için ${proposal ? 'öner' : move ? 'ertele' : 'randevu ver'}`
                : 'Saat seç: ajandada boş bir yere tıkla'}
            </button>
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {!active && ws && me && (
        <>
          <RequestList key={reqKey} workspaceId={ws} me={me} onChanged={() => void load()} />
          <PublicRequests workspaceId={ws} expertId={me} onChanged={() => void load()} />
        </>
      )}
      {intake && ws && (
        <IntakeDialog
          appointmentId={intake.id}
          workspaceId={ws}
          clientName={intake.name}
          when={intake.when}
          onClose={() => setIntake(null)}
        />
      )}
      {open && !active && (
        <AppointmentCard
          a={open}
          me={me}
          withNote
          onNoteChanged={onNoteChanged}
          onChanged={() => {
            setOpen(null);
            void load();
          }}
          onMove={(a) => {
            setMove(a);
            setOpen(null);
          }}
        />
      )}

      <WeekAgenda
        days={days}
        loads={loads}
        appts={appts}
        avail={avail}
        closed={clinicHours}
        {...(free ? { free } : {})}
        picked={picked}
        pickedLabel={clientName}
        {...(dur ? { duration: dur } : {})}
        hideId={move?.id ?? null}
        noted={noted}
        selectedId={open?.id ?? null}
        onPick={setPicked}
        {...(active ? {} : { onOpen: (a: Appt) => setOpen(open?.id === a.id ? null : a) })}
      />

      {avail.length === 0 && (
        <p className="muted">
          Kendi randevu saatlerinizi aşağıdan girerseniz doluluk ona göre hesaplanır ve danışanların
          erteleyebileceği saatler belirlenir.
        </p>
      )}
      <details className="card">
        <summary>Kendi randevu saatlerim</summary>
        <AvailabilityEditor workspaceId={ws} expertId={me} onSaved={loadAvail} />
      </details>
      <details className="card">
        <summary>İzin günlerim</summary>
        <TimeOffEditor workspaceId={ws} expertId={me} onSaved={() => void load()} />
      </details>
      {manager && (
        <details className="card">
          <summary>Kliniğin kapalı günleri (tatil, bayram)</summary>
          <TimeOffEditor workspaceId={ws} expertId={null} onSaved={() => void load()} />
        </details>
      )}
      <PastList ws={ws} me={me} all={false} title="Geçmiş görüşmeler (60 gün)" />
      {manager && <PastList ws={ws} me={me} all title="Tüm uzmanların yaklaşan randevuları" />}
    </section>
  );
}

/** Liste görünümü: açılınca okunur (gereksiz sorgu yok). */
function PastList({ ws, me, all, title }: { ws: string; me: string; all: boolean; title: string }) {
  const [rows, setRows] = useState<Appt[] | null>(null);
  const load = useCallback(async () => {
    const now = Date.now();
    setRows(
      await loadAppointments({
        workspaceId: ws,
        ...(all
          ? { from: new Date(now) }
          : { expertId: me, from: new Date(now - 60 * 86_400_000), to: new Date(now) }),
      }).then((r) => (all ? r : r.reverse())),
    );
  }, [ws, me, all]);
  // Notlar liste açılınca tek sorguda (kart başına ayrı sorgu yok).
  const targets = noteTargetIds(rows ?? [], me);
  const { notes, has } = useNotesFor(targets);
  return (
    <details
      className="card"
      onToggle={(e) => (e.currentTarget.open && !rows ? void load() : undefined)}
    >
      <summary>{title}</summary>
      <div className="stack">
        {rows?.length === 0 && <p className="muted">Kayıt yok.</p>}
        {rows && !targets.every(has) && <p className="muted">Yükleniyor…</p>}
        {rows &&
          targets.every(has) &&
          rows.map((a) => (
            <AppointmentCard
              key={a.id}
              a={a}
              me={me}
              withNote
              sessionNote={notes.get(a.id) ?? null}
              onChanged={() => void load()}
            />
          ))}
      </div>
    </details>
  );
}
