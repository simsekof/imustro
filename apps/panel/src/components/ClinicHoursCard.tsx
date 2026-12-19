import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
let seq = 0;

interface Row {
  key: number;
  weekday: number;
  start: string;
  end: string;
}

/**
 * Kliniğin açılış-kapanış saatleri. Yüz yüze görüşmeler ve uzmanın klinikten bağlandığı
 * çevrim içi görüşmeler bu saatlerin dışına verilemez. Liste boşsa sınır yoktur.
 */
export function ClinicHoursCard({ workspaceId }: { workspaceId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase
      .from('workspace_hours')
      .select('hours')
      .eq('workspace_id', workspaceId)
      .maybeSingle()
      .then(({ data }) =>
        setRows(
          (((data?.hours ?? []) as Omit<Row, 'key'>[]) ?? []).map((h) => ({ ...h, key: ++seq })),
        ),
      );
  }, [workspaceId]);

  if (!rows) return null;
  const patch = (i: number, p: Partial<Row>) =>
    setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function save() {
    if (!rows) return;
    if (rows.some((r) => r.end <= r.start))
      return setMsg({ ok: false, text: 'Kapanış saati açılıştan sonra olmalı.' });
    setBusy(true);
    const { error } = await supabase.rpc('set_clinic_hours', {
      p_workspace_id: workspaceId,
      p_hours: rows.map(({ key: _k, ...h }) => h),
      p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',
    });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi.' });
  }

  return (
    <div className="card stack">
      <strong>Kliniğin çalışma saatleri</strong>
      <p className="muted" style={{ margin: 0 }}>
        Yüz yüze görüşmeler ve uzmanın klinikten bağlandığı çevrim içi görüşmeler bu saatlerin
        dışına verilemez. Uzmanın klinik dışından yaptığı çevrim içi görüşmeler etkilenmez.
        {rows.length === 0 && ' Şu an saat girilmedi: sınır yok.'}
      </p>
      {rows.map((r, i) => (
        <div key={r.key} className="row">
          <select value={r.weekday} onChange={(e) => patch(i, { weekday: Number(e.target.value) })}>
            {DAYS.map((d, k) => (
              <option key={d} value={k + 1}>
                {d}
              </option>
            ))}
          </select>
          <input
            type="time"
            value={r.start}
            onChange={(e) => patch(i, { start: e.target.value })}
          />
          <span>–</span>
          <input type="time" value={r.end} onChange={(e) => patch(i, { end: e.target.value })} />
          <button
            type="button"
            className="secondary"
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
          >
            Kaldır
          </button>
        </div>
      ))}
      <div className="row">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            const last = rows[rows.length - 1];
            setRows([
              ...rows,
              {
                key: ++seq,
                weekday: last ? (last.weekday % 7) + 1 : 1,
                start: last?.start ?? '09:00',
                end: last?.end ?? '19:00',
              },
            ]);
          }}
        >
          + Gün ekle
        </button>
        <button type="button" disabled={busy} onClick={() => void save()}>
          Kaydet
        </button>
        {msg && <span className={msg.ok ? 'ok' : 'error'}>{msg.text}</span>}
      </div>
    </div>
  );
}
