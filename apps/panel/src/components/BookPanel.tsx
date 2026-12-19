import { useEffect, useMemo, useState } from 'react';
import { fmtWhen } from '../lib/appointments';
import {
  type BoardAppt,
  type BoardHome,
  type BoardRequest,
  type DeskClient,
  hm,
  loadDeskClients,
} from '../lib/secretary';
import { supabase } from '../lib/supabase';
import {
  bookSeries,
  type Repeat,
  SeriesFields,
  type SeriesItem,
  SeriesPreview,
} from './ApptExtras';

export type BookTarget =
  | { kind: 'new' }
  | { kind: 'move'; appt: BoardAppt }
  | { kind: 'propose'; request: BoardRequest };

type Place = 'in_person' | 'online_clinic' | 'online_out';

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Panoda randevu verme / erteleme / başka saat önerme. Saatler sunucudan
 * (available_slots) gelir; oda gerekiyorsa yalnız boş oda olan saatler döner.
 * Oda "otomatik" bırakılırsa sunucu uzmanın tercihine göre boş odayı seçer.
 */
export function BookPanel({
  ws,
  home,
  day,
  target,
  onDay,
  onCancel,
  onDone,
}: {
  ws: string;
  home: BoardHome;
  day: Date;
  target: BookTarget;
  onDay: (d: Date) => void;
  onCancel: () => void;
  onDone: (r: {
    created: string | null;
    expertId: string;
    clientName: string;
    startsAt: string;
  }) => void;
}) {
  const fixed =
    target.kind === 'move' ? target.appt : target.kind === 'propose' ? target.request : null;
  const [clients, setClients] = useState<DeskClient[] | null>(null);
  const [clientId, setClientId] = useState(fixed?.client_id ?? '');
  const [expertId, setExpertId] = useState(fixed?.expert_id ?? home.experts[0]?.id ?? '');
  const expert = home.experts.find((e) => e.id === expertId);
  const [duration, setDuration] = useState<number | null>(fixed?.duration_min ?? null);
  const roomsOn = home.rooms.some((r) => r.active);
  const [place, setPlace] = useState<Place>(
    expert?.onsite === false ? 'online_out' : 'online_clinic',
  );
  const [room, setRoom] = useState('');
  const [any, setAny] = useState(false);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [repeat, setRepeat] = useState<Repeat>({ every: 0, count: 6 });
  const [summary, setSummary] = useState<string | null>(null);
  const [preview, setPreview] = useState<SeriesItem[] | null>(null);
  const series = target.kind === 'new' && repeat.every > 0;
  // Seçim değişince önizleme yeniden alınmalı.
  // biome-ignore lint/correctness/useExhaustiveDependencies: değişince sıfırlanır
  useEffect(() => {
    setPreview(null);
  }, [picked, repeat, clientId, expertId, duration, place, room]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target.kind !== 'new') return;
    void loadDeskClients(ws)
      .then(setClients)
      .catch((e: Error) => setError(e.message));
  }, [ws, target.kind]);

  // Danışan seçilince tek uzmanı varsa o uzman gelir.
  const client = clients?.find((c) => c.client_id === clientId);
  useEffect(() => {
    const only = client?.experts.length === 1 ? client.experts[0]?.id : undefined;
    if (only && home.experts.some((e) => e.id === only)) setExpertId(only);
  }, [client, home.experts]);

  // Uzman değişince süre ve yer alışkanlığı.
  useEffect(() => {
    if (fixed) return;
    const e = home.experts.find((x) => x.id === expertId);
    if (!e) return;
    setDuration((d) =>
      d && e.durations.includes(d) ? d : (e.durations[e.durations.length - 1] ?? null),
    );
    setPlace((p) => (p === 'in_person' ? p : e.onsite ? 'online_clinic' : 'online_out'));
  }, [expertId, home.experts, fixed]);

  const mode = place === 'in_person' ? 'in_person' : 'online';
  const onsite = place !== 'online_out';
  const needsRoom = roomsOn && target.kind === 'new' && place !== 'online_out';

  // Günün boş saatleri: gün, uzman, süre ya da yer değişince tek istek.
  useEffect(() => {
    setPicked(null);
    if (!expertId || !duration) return setSlots(null);
    const exceptId = target.kind === 'move' ? target.appt.id : null;
    void supabase
      .rpc('available_slots', {
        p_expert_id: expertId,
        p_workspace_id: ws,
        p_duration: duration,
        p_from: ymd(day),
        p_days: 1,
        p_any: any,
        ...(exceptId ? { p_except: exceptId } : {}),
        ...(target.kind === 'new'
          ? { p_mode: mode, p_onsite: onsite }
          : target.kind === 'move'
            ? { p_mode: target.appt.mode, p_onsite: target.appt.onsite }
            : { p_mode: target.request.mode }),
      })
      .then(({ data, error: e }) => {
        if (e) setError(e.message);
        setSlots(((data ?? []) as string[]).filter((s) => new Date(s).getTime() > Date.now()));
      });
  }, [ws, expertId, duration, day, any, mode, onsite, target]);

  const clientName =
    (target.kind === 'move'
      ? target.appt.client_name
      : target.kind === 'propose'
        ? target.request.client_name
        : client?.name) ?? 'Danışan';

  async function save() {
    if (!picked || !duration) return;
    setBusy(true);
    if (series) {
      const r = await bookSeries({
        dryRun: !preview,
        ws,
        clientId,
        first: picked,
        duration,
        repeat,
        expertId,
        mode,
        onsite: roomsOn ? onsite : null,
        roomId: needsRoom && room ? room : null,
        note: note.trim(),
      });
      setBusy(false);
      if (r.error) return setError(r.error);
      if (!preview) return setPreview(r.items);
      setSummary(r.summary);
      if (r.firstId) onDone({ created: r.firstId, expertId, clientName, startsAt: picked });
      return;
    }
    const res =
      target.kind === 'move'
        ? await supabase.rpc('reschedule_appointment', {
            p_id: target.appt.id,
            p_starts_at: picked,
            p_note: note.trim(),
          })
        : target.kind === 'propose'
          ? await supabase.rpc('propose_other_time', {
              p_id: target.request.id,
              p_starts_at: picked,
              p_note: note.trim(),
            })
          : await supabase.rpc('book_appointment', {
              p_workspace_id: ws,
              p_client_id: clientId,
              p_starts_at: picked,
              p_duration: duration,
              p_note: note.trim(),
              p_expert_id: expertId,
              p_mode: mode,
              p_onsite: roomsOn ? onsite : null,
              p_room_id: needsRoom && room ? room : null,
            });
    setBusy(false);
    if (res.error) return setError(res.error.message);
    onDone({
      created: target.kind === 'new' ? (res.data as string) : null,
      expertId,
      clientName,
      startsAt: picked,
    });
  }

  const title =
    target.kind === 'move'
      ? `${clientName} · randevuyu ertele (şu an: ${fmtWhen(target.appt.starts_at)})`
      : target.kind === 'propose'
        ? `${clientName} için başka saat öner (istediği: ${fmtWhen(target.request.starts_at)})`
        : 'Yeni randevu';
  const sortedClients = useMemo(
    () => [...(clients ?? [])].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'tr')),
    [clients],
  );

  return (
    <div className="card stack book-card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{title}</strong>
        <button type="button" className="secondary" onClick={onCancel}>
          Vazgeç
        </button>
      </div>
      {target.kind === 'new' && (
        <>
          <label>
            Danışan
            <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">{clients ? 'Danışan seçin…' : 'Yükleniyor…'}</option>
              {sortedClients.map((c) => (
                <option key={c.client_id} value={c.client_id}>
                  {c.name ?? 'Danışan'}
                  {c.phone ? ` · ${c.phone}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Uzman
            <select value={expertId} onChange={(e) => setExpertId(e.target.value)}>
              {home.experts.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            {(expert?.durations ?? []).map((d) => (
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
          <span className="muted">Görüşme</span>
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
              onClick={() => setPlace(expert?.onsite === false ? 'online_out' : 'online_clinic')}
            >
              Çevrim içi
            </button>
          </fieldset>
          {roomsOn && place !== 'in_person' && (
            <>
              <span className="muted">Uzman nerede olacak?</span>
              <fieldset className="seg" aria-label="Uzman nerede">
                <button
                  type="button"
                  aria-pressed={place === 'online_clinic'}
                  onClick={() => setPlace('online_clinic')}
                >
                  Klinikte
                </button>
                <button
                  type="button"
                  aria-pressed={place === 'online_out'}
                  onClick={() => setPlace('online_out')}
                >
                  Klinik dışında
                </button>
              </fieldset>
            </>
          )}
          {needsRoom && (
            <label>
              Oda
              <select value={room} onChange={(e) => setRoom(e.target.value)}>
                <option value="">Otomatik: boş olan (uzmanın tercihi önce)</option>
                {home.rooms
                  .filter((r) => r.active)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </>
      )}
      <label>
        Gün
        <input
          type="date"
          value={ymd(day)}
          min={ymd(new Date())}
          onChange={(e) => {
            const [y, m, d] = e.target.value.split('-').map(Number);
            if (y && m && d) onDay(new Date(y, m - 1, d));
          }}
        />
      </label>
      <div className="slot-grid">
        {slots === null && <span className="muted">Uzman ve süre seçin.</span>}
        {slots?.length === 0 && (
          <span className="muted">
            Bu gün boş saat yok
            {needsRoom ? ' (ya da boş oda yok)' : ''}. Başka gün seçin.
          </span>
        )}
        {slots?.map((s) => (
          <button
            key={s}
            type="button"
            className={s === picked ? '' : 'secondary'}
            aria-pressed={s === picked}
            onClick={() => setPicked(s)}
          >
            {hm(s)}
          </button>
        ))}
      </div>
      {target.kind === 'new' && <SeriesFields value={repeat} onChange={setRepeat} />}
      <label className="check">
        <input type="checkbox" checked={any} onChange={(e) => setAny(e.target.checked)} />
        Uzmanın uygun saatleri dışındaki saatleri de göster
      </label>
      <input
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Kısa not (isteğe bağlı, danışan görür)"
      />
      {error && <p className="error">{error}</p>}
      {preview && <SeriesPreview items={preview} />}
      {summary && <p className="muted">{summary}</p>}
      <button
        type="button"
        disabled={busy || !picked || (target.kind === 'new' && !clientId)}
        onClick={() => void save()}
      >
        {target.kind === 'new' && !clientId
          ? 'Önce danışan seçin'
          : picked
            ? series
              ? preview
                ? 'Seriyi onayla ve ver'
                : 'Tarihleri göster'
              : `${hm(picked)} için ${target.kind === 'move' ? 'ertele' : target.kind === 'propose' ? 'öner' : 'randevu ver'}`
            : 'Bir saat seçin'}
      </button>
    </div>
  );
}
