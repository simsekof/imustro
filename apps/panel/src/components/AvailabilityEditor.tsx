import { useEffect, useState } from 'react';
import { type HoursRow, loadClinicHours, outsideClinic } from '../lib/clinicHours';
import { hoursText } from '../lib/secretary';
import { supabase } from '../lib/supabase';

let seq = 0;
const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];

interface Slot {
  /** Yalnız liste anahtarı; sunucuya gitmez. */
  key: number;
  weekday: number;
  start: string;
  end: string;
  kind: SlotKind;
}

export type SlotKind = 'both' | 'online' | 'in_person';
export const SLOT_KIND_LABEL: Record<SlotKind, string> = {
  both: 'Çevrim içi ve yüz yüze',
  online: 'Yalnız çevrim içi',
  in_person: 'Yalnız yüz yüze',
};

/** Uzmanın haftalık uygun saatleri: danışan ertelerken yalnız bunlardan boş olanı seçer. */
export function AvailabilityEditor({
  workspaceId,
  expertId,
  onSaved,
}: {
  workspaceId: string;
  expertId: string;
  onSaved?: () => void;
}) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clinic, setClinic] = useState<HoursRow[]>([]);
  useEffect(() => {
    void loadClinicHours(workspaceId).then(setClinic);
  }, [workspaceId]);

  useEffect(() => {
    void supabase
      .from('expert_availability')
      .select('weekday, start_time, end_time, kind')
      .eq('workspace_id', workspaceId)
      .eq('expert_id', expertId)
      .order('weekday')
      .order('start_time')
      .then(({ data }) =>
        setSlots(
          (
            (data ?? []) as {
              weekday: number;
              start_time: string;
              end_time: string;
              kind: SlotKind;
            }[]
          ).map((r) => ({
            key: ++seq,
            weekday: r.weekday,
            start: r.start_time.slice(0, 5),
            end: r.end_time.slice(0, 5),
            kind: r.kind ?? 'both',
          })),
        ),
      );
  }, [workspaceId, expertId]);

  const patch = (i: number, p: Partial<Slot>) =>
    setSlots((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('set_availability', {
      p_workspace_id: workspaceId,
      p_slots: slots.map(({ key: _k, ...x }) => x),
      p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',
      p_expert_id: expertId,
    });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi' });
    if (!error) onSaved?.();
  }

  return (
    <div className="stack">
      {slots.length === 0 && (
        <p className="muted">
          Henüz uygun saat girilmedi. Danışanlar ancak bu saatlere erteleyebilir.
        </p>
      )}
      {clinic.length > 0 && (
        <p className="muted" style={{ margin: 0 }}>
          Kliniğin açık saatleri: <b>{hoursText(clinic)}</b>. Yüz yüze görüşmeler bu saatlerin
          dışına verilemez.
        </p>
      )}
      <p className="muted" style={{ margin: 0 }}>
        Her aralık için görüşme türünü seç: danışan çevrim içi randevu isterken yalnız çevrim içi ya
        da ortak aralıkları, yüz yüze isterken yalnız yüz yüze ya da ortak aralıkları görür.
      </p>
      {slots.map((s, i) => (
        <div key={s.key} className="row">
          <select value={s.weekday} onChange={(e) => patch(i, { weekday: Number(e.target.value) })}>
            {DAYS.map((d, k) => (
              <option key={d} value={k + 1}>
                {d}
              </option>
            ))}
          </select>
          <input
            type="time"
            value={s.start}
            onChange={(e) => patch(i, { start: e.target.value })}
          />
          <span>–</span>
          <input type="time" value={s.end} onChange={(e) => patch(i, { end: e.target.value })} />
          <select
            value={s.kind}
            aria-label="Görüşme türü"
            onChange={(e) => patch(i, { kind: e.target.value as SlotKind })}
          >
            {(Object.keys(SLOT_KIND_LABEL) as SlotKind[]).map((k) => (
              <option key={k} value={k}>
                {SLOT_KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="secondary"
            onClick={() => setSlots(slots.filter((_, j) => j !== i))}
          >
            Kaldır
          </button>
          {s.kind !== 'online' && outsideClinic(clinic, s) && (
            <small className="error">
              Klinik bu aralığın bir kısmında kapalı: yüz yüze randevu yalnız açık saatlerde
              verilir.
            </small>
          )}
        </div>
      ))}
      <div className="row">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            const last = slots[slots.length - 1];
            setSlots([
              ...slots,
              {
                key: ++seq,
                weekday: last ? (last.weekday % 7) + 1 : 1,
                start: '09:00',
                end: '17:00',
                kind: last?.kind ?? 'both',
              },
            ]);
          }}
        >
          + Aralık ekle
        </button>
        <button type="button" disabled={busy} onClick={() => void save()}>
          Kaydet
        </button>
        {msg && <span className={msg.ok ? 'ok' : 'error'}>{msg.text}</span>}
      </div>
    </div>
  );
}
