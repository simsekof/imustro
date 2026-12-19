import {
  type AvailRow,
  type DayLoad,
  dayKey,
  type FreeRange,
  gridHours,
  isoWeekday,
  minOfDay,
  offRanges,
  pickSlot,
} from '@imustro/shared';
import type { Appt } from '../lib/appointments';
import { closedRanges, type HoursRow } from '../lib/clinicHours';

const H = 48; // bir saatin yüksekliği (px)

/**
 * Haftalık ajanda (7 sütun): başlıkta doluluk çubuğu, saat çizelgesinde
 * süreyle orantılı görüşmeler, uygun olmayan saatler gri, şimdi çizgisi.
 * Randevu verirken/ertelerken boşluklar kesikli; tıklanan yere randevu oturur.
 */
export function WeekAgenda({
  days,
  loads,
  appts,
  avail,
  free,
  noted,
  closed,
  picked,
  pickedLabel,
  duration,
  hideId,
  selectedId,
  onPick,
  onOpen,
}: {
  days: readonly Date[];
  loads: readonly DayLoad[];
  appts: readonly Appt[];
  avail: readonly AvailRow[];
  free?: ReadonlyMap<string, FreeRange[]>;
  /** Notu olan randevular (yalnız uzmanın kendi notları). */
  noted?: ReadonlySet<string>;
  /** Kliniğin açık saatleri (boşsa sınır yok): dışı açık gri taranır. */
  closed?: readonly HoursRow[];
  picked?: string | null;
  pickedLabel?: string;
  duration?: number;
  hideId?: string | null;
  selectedId?: string | null;
  onPick?: (iso: string) => void;
  onOpen?: (a: Appt) => void;
}) {
  const live = appts.filter((a) => a.status !== 'cancelled' && a.id !== hideId);
  const pts = [
    ...avail.flatMap((r) => [
      Number(r.start.slice(0, 2)) * 60,
      Number(r.end.slice(0, 2)) * 60 + 59,
    ]),
    ...live.flatMap((a) => [minOfDay(a.starts_at), minOfDay(a.starts_at) + a.duration_min]),
  ];
  const { from, to } = gridHours(pts);
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  const y = (m: number) => ((m - from * 60) / 60) * H;
  const height = (to - from) * H;
  const now = new Date();
  const booking = !!free;

  return (
    <div className="agenda">
      <div className="agenda-head">
        <div />
        {loads.map((l) => (
          <div key={l.key} className={`agenda-day${dayKey(now) === l.key ? ' today' : ''}`}>
            <span>{l.date.toLocaleDateString('tr-TR', { weekday: 'short' })}</span>
            <b>{l.date.getDate()}</b>
            <i title={`${l.count} görüşme`}>
              <em style={{ width: `${l.ratio * 100}%` }} className={l.ratio > 0.9 ? 'full' : ''} />
            </i>
            <small>{l.count ? `${l.count} görüşme` : l.capacityMin ? 'boş' : 'kapalı'}</small>
          </div>
        ))}
      </div>
      <div className="agenda-body" style={{ height }}>
        <div className="agenda-hours">
          {hours.map((h) => (
            <span key={h} style={{ top: (h - from) * H }}>
              {String(h).padStart(2, '0')}.00
            </span>
          ))}
        </div>
        {days.map((d) => {
          const k = dayKey(d);
          const dayAppts = live.filter((a) => dayKey(a.starts_at) === k);
          return (
            <div key={k} className="agenda-col">
              {hours.map((h) => (
                <div key={h} className="agenda-line" style={{ top: (h - from) * H }} />
              ))}
              {offRanges(avail, isoWeekday(d), from * 60, to * 60).map((o) => (
                <div
                  key={`o${o.start}`}
                  className="agenda-off"
                  style={{ top: y(o.start), height: ((o.end - o.start) / 60) * H }}
                />
              ))}
              {closedRanges(closed ?? [], isoWeekday(d), from * 60, to * 60).map((o) => (
                <div
                  key={`c${o.start}`}
                  className="agenda-closed"
                  title="Klinik kapalı (yalnız dışarıdan çevrim içi görüşme verilebilir)"
                  style={{ top: y(o.start), height: ((o.end - o.start) / 60) * H }}
                />
              ))}
              {free?.get(k)?.map((f) => {
                // Görünen saat aralığına kırpılır: gün başlığının üstüne taşmasın.
                const s0 = Math.max(f.start, from * 60);
                const e0 = Math.min(f.end, to * 60);
                if (e0 <= s0) return null;
                return (
                  <button
                    key={`f${f.start}`}
                    type="button"
                    className="agenda-free"
                    style={{ top: y(s0) + 1, height: ((e0 - s0) / 60) * H - 2 }}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      onPick?.(pickSlot(f, s0 + ((e.clientY - r.top) / H) * 60));
                    }}
                  >
                    Boş
                  </button>
                );
              })}
              {dayAppts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  disabled={!onOpen}
                  onClick={() => onOpen?.(a)}
                  className={`agenda-appt${booking || a.status !== 'scheduled' ? ' grey' : ''}${selectedId === a.id ? ' sel' : ''}`}
                  style={{
                    top: y(minOfDay(a.starts_at)) + 1,
                    height: Math.max(18, (a.duration_min / 60) * H - 2),
                  }}
                  title={`${a.client?.display_name ?? 'Danışan'} · ${a.duration_min} dk`}
                >
                  <b>{a.client?.display_name || 'Danışan'}</b>
                  {noted?.has(a.id) && (
                    <span className="has-note" role="img" aria-label="Notu var" title="Notu var">
                      ✎
                    </span>
                  )}
                  <span>
                    {new Date(a.starts_at).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {a.status === 'completed' ? ' ✓' : ''}
                  </span>
                </button>
              ))}
              {picked && dayKey(picked) === k && (
                <div
                  className="agenda-appt picked"
                  style={{ top: y(minOfDay(picked)) + 1, height: ((duration ?? 50) / 60) * H - 2 }}
                >
                  <b>{pickedLabel ?? 'Yeni randevu'}</b>
                  <span>
                    {new Date(picked).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              )}
              {dayKey(now) === k && minOfDay(now) >= from * 60 && minOfDay(now) < to * 60 && (
                <div className="agenda-now" style={{ top: y(minOfDay(now)) }} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
