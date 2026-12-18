import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { fmtKurus } from '../lib/appointments';
import {
  type ExpertReport,
  occupancy,
  RANGE_LABEL,
  type RangeKey,
  rangeOf,
  totals,
} from '../lib/reports';
import { supabase } from '../lib/supabase';

interface Summary {
  experts: ExpertReport[];
  weeks: { week: string; completed: number; no_show: number; cancelled: number }[];
}

interface ScaleRow {
  instrument_id: string;
  name: string;
  hidden: boolean;
  clients?: number;
  first_avg?: number;
  last_avg?: number;
  better?: 'lower' | 'higher' | null;
  improved?: number | null;
  worsened?: number | null;
}

const pctText = (v: number | null) => (v === null ? '—' : `%${v}`);

/**
 * Raporlar: yönetici tüm uzmanları (ya da seçtiğini), uzman yalnız kendini görür.
 * Ölçek eğilimi anonimdir: kişi adı yok, az danışanlı ölçekte sayılar gizlenir.
 * Sayfa açılınca iki istek (özet + ölçek); her şey sunucuda hesaplanır.
 */
export function ReportsPage() {
  const { current, roles } = useAuth();
  const ws = current?.id ?? null;
  const manager = roles.includes('owner') || roles.includes('admin');
  const [preset, setPreset] = useState<RangeKey | 'custom'>('this_month');
  const [[from, to], setRange] = useState(() => rangeOf('this_month'));
  const [expert, setExpert] = useState('');
  const [sum, setSum] = useState<Summary | null>(null);
  const [scales, setScales] = useState<{ min_group: number; instruments: ScaleRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allExperts, setAllExperts] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    if (!ws) return;
    setError(null);
    const args = {
      p_workspace_id: ws,
      p_from: from,
      p_to: to,
      ...(expert ? { p_expert_id: expert } : {}),
    };
    const [a, b] = await Promise.all([
      supabase.rpc('report_summary', args),
      supabase.rpc('scale_report', args),
    ]);
    if (a.error || b.error) return setError((a.error ?? b.error)?.message ?? 'Hata');
    const s = a.data as Summary;
    setSum(s);
    setScales(b.data as { min_group: number; instruments: ScaleRow[] });
    if (!expert) setAllExperts(s.experts.map((e) => ({ id: e.expert_id, name: e.name })));
  }, [ws, from, to, expert]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ws) return null;
  const t = sum ? totals(sum.experts) : null;
  const maxWeek = Math.max(
    1,
    ...(sum?.weeks ?? []).map((w) => w.completed + w.no_show + w.cancelled),
  );

  return (
    <section className="stack wide">
      <h1>Raporlar</h1>
      <div className="row">
        {(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => (
          <button
            key={k}
            type="button"
            className={preset === k ? '' : 'secondary'}
            aria-pressed={preset === k}
            onClick={() => {
              setPreset(k);
              setRange(rangeOf(k));
            }}
          >
            {RANGE_LABEL[k]}
          </button>
        ))}
        <input
          type="date"
          aria-label="Başlangıç"
          value={from}
          onChange={(e) => {
            setPreset('custom');
            setRange([e.target.value, to]);
          }}
        />
        <input
          type="date"
          aria-label="Bitiş"
          value={to}
          min={from}
          onChange={(e) => {
            setPreset('custom');
            setRange([from, e.target.value]);
          }}
        />
        {manager && allExperts.length > 1 && (
          <select aria-label="Uzman" value={expert} onChange={(e) => setExpert(e.target.value)}>
            <option value="">Tüm uzmanlar</option>
            {allExperts.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && <p className="error">{error}</p>}

      {t && (
        <div className="grid-3">
          <Stat value={String(t.completed)} label="yapılan görüşme" />
          <Stat value={pctText(t.occupancy)} label="doluluk (uygun saatlere göre)" />
          <Stat value={String(t.scheduled)} label="planlı (henüz yapılmadı)" />
          <Stat value={pctText(t.noShowRate)} label={`gelmedi oranı (${t.noShow} görüşme)`} />
          <Stat value={pctText(t.cancelRate)} label={`iptal oranı (${t.cancelled} randevu)`} />
          <Stat
            value={fmtKurus(t.paid)}
            label={t.pending ? `tahsil edilen · ${fmtKurus(t.pending)} bekliyor` : 'tahsil edilen'}
          />
        </div>
      )}

      {sum && sum.experts.length > 0 && (
        <div className="card">
          <table className="table">
            <thead>
              <tr>
                <th>Uzman</th>
                <th>Doluluk</th>
                <th>Yapıldı</th>
                <th>Gelmedi</th>
                <th>İptal</th>
                <th>Danışan</th>
                <th>Tahsil edilen</th>
                <th>Bekleyen</th>
              </tr>
            </thead>
            <tbody>
              {sum.experts.map((e) => {
                const o = occupancy(e);
                return (
                  <tr key={e.expert_id}>
                    <td>{e.name || 'Uzman'}</td>
                    <td>
                      {o === null ? (
                        <span className="muted" title="Uygun saat girilmemiş">
                          —
                        </span>
                      ) : (
                        <>
                          %{o}
                          <span className="bar">
                            <i style={{ width: `${o}%` }} />
                          </span>
                        </>
                      )}
                    </td>
                    <td>{e.completed}</td>
                    <td>{e.no_show}</td>
                    <td>{e.cancelled}</td>
                    <td>{e.clients}</td>
                    <td>{fmtKurus(e.paid_kurus)}</td>
                    <td>{e.pending_kurus ? fmtKurus(e.pending_kurus) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {sum && sum.weeks.length > 0 && (
        <fieldset className="card stack">
          <legend>Haftalara göre görüşmeler</legend>
          {sum.weeks.map((w) => (
            <div key={w.week} className="row" style={{ alignItems: 'center' }}>
              <span style={{ width: '7rem' }} className="muted">
                {new Date(w.week).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}
              </span>
              <span className="bar grow" title={`${w.completed} yapıldı`}>
                <i style={{ width: `${(w.completed / maxWeek) * 100}%` }} />
              </span>
              <small style={{ width: '14rem' }}>
                {w.completed} yapıldı · {w.no_show} gelmedi · {w.cancelled} iptal
              </small>
            </div>
          ))}
        </fieldset>
      )}

      {scales && (
        <fieldset className="card stack">
          <legend>Ölçek eğilimleri (anonim)</legend>
          <p className="muted" style={{ margin: 0 }}>
            Bu aralıkta ölçeği en az iki kez dolduran danışanların ilk ve son toplam puanı. Kişi
            bilgisi gösterilmez; {scales.min_group} danışandan az olan ölçeklerde sayılar gizlenir.
            Yalnız danışana açık (uzmana özel olmayan) ölçekler sayılır.
          </p>
          {scales.instruments.length === 0 && <p className="muted">Bu aralıkta veri yok.</p>}
          {scales.instruments.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Ölçek</th>
                  <th>Danışan</th>
                  <th>İlk ortalama</th>
                  <th>Son ortalama</th>
                  <th>İyileşen / kötüleşen</th>
                  {manager && <th>İyi yön</th>}
                </tr>
              </thead>
              <tbody>
                {scales.instruments.map((s) => (
                  <tr key={s.instrument_id}>
                    <td>{s.name}</td>
                    {s.hidden ? (
                      <td colSpan={4} className="muted">
                        Az sayıda danışan (gizli)
                      </td>
                    ) : (
                      <>
                        <td>{s.clients}</td>
                        <td>{s.first_avg}</td>
                        <td>{s.last_avg}</td>
                        <td>
                          {s.better ? (
                            `${s.improved} / ${s.worsened}`
                          ) : (
                            <span className="muted">İyi yön seçilmedi</span>
                          )}
                        </td>
                      </>
                    )}
                    {manager && (
                      <td>
                        <OutcomeRule ws={ws} row={s} onSaved={() => void load()} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </fieldset>
      )}
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="card stat">
      <div>
        <strong>{value}</strong>
        <span className="muted">{label}</span>
      </div>
    </div>
  );
}

/** Yönetici, ölçekte düşük mü yüksek mi puanın iyi olduğunu ve en az değişimi seçer. */
function OutcomeRule({ ws, row, onSaved }: { ws: string; row: ScaleRow; onSaved: () => void }) {
  const [min, setMin] = useState('');
  async function save(better: string, minChange: string) {
    const { error } = await supabase.rpc('set_instrument_outcome', {
      p_workspace_id: ws,
      p_instrument_id: row.instrument_id,
      p_better: better || null,
      p_min_change: Number(minChange.replace(',', '.')) || 0,
    });
    if (!error) onSaved();
  }
  return (
    <span className="row tight">
      <select
        aria-label="İyi yön"
        value={row.better ?? ''}
        onChange={(e) => void save(e.target.value, min)}
      >
        <option value="">Seçilmedi</option>
        <option value="lower">Düşük puan iyi</option>
        <option value="higher">Yüksek puan iyi</option>
      </select>
      {row.better && (
        <input
          aria-label="En az değişim"
          placeholder="En az değişim"
          inputMode="decimal"
          value={min}
          style={{ width: '7rem' }}
          onChange={(e) => setMin(e.target.value)}
          onBlur={() => min && void save(row.better ?? '', min)}
        />
      )}
    </span>
  );
}
