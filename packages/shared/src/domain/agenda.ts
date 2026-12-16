/**
 * Uzman ajandasının saf mantığı (panel ve mobil ortak): günün doluluğu,
 * hafta günleri ve boş başlangıç saatlerinin "Boş" aralıklara birleştirilmesi.
 * Tüm saatler cihazın yerel saatiyle.
 */

export interface AvailRow {
  /** Pazartesi = 1 … Pazar = 7. */
  weekday: number;
  /** "09:00" */
  start: string;
  end: string;
}

export interface AgendaAppt {
  starts_at: string;
  duration_min: number;
  status: string;
}

export const isoWeekday = (d: Date) => ((d.getDay() + 6) % 7) + 1;

export const dayKey = (d: Date | string) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
};

export const hhmmToMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export const minOfDay = (d: Date | string) => {
  const x = new Date(d);
  return x.getHours() * 60 + x.getMinutes();
};

/** Pazartesi 00:00. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - (isoWeekday(x) - 1));
  return x;
}

export function nextDays(from: Date, n: number): Date[] {
  return Array.from(
    { length: n },
    (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i),
  );
}

export type LoadLevel = 'free' | 'light' | 'busy' | 'full';

export interface DayLoad {
  key: string;
  date: Date;
  count: number;
  bookedMin: number;
  capacityMin: number;
  /** 0..1: dolu dakika / uygun dakika (uygun saat yoksa görüşme sayısı / 6). */
  ratio: number;
  level: LoadLevel;
}

export function dayLoad(
  date: Date,
  appts: readonly AgendaAppt[],
  avail: readonly AvailRow[],
): DayLoad {
  const key = dayKey(date);
  const mine = appts.filter((a) => a.status !== 'cancelled' && dayKey(a.starts_at) === key);
  const bookedMin = mine.reduce((s, a) => s + a.duration_min, 0);
  const wd = isoWeekday(date);
  const capacityMin = avail
    .filter((r) => r.weekday === wd)
    .reduce((s, r) => s + Math.max(0, hhmmToMin(r.end) - hhmmToMin(r.start)), 0);
  const ratio = Math.min(1, capacityMin > 0 ? bookedMin / capacityMin : mine.length / 6);
  const level: LoadLevel =
    mine.length === 0 ? 'free' : ratio < 0.4 ? 'light' : ratio < 0.9 ? 'busy' : 'full';
  return { key, date, count: mine.length, bookedMin, capacityMin, ratio, level };
}

export interface FreeRange {
  /** Gün içindeki dakika. */
  start: number;
  end: number;
  slots: string[];
}

/** Art arda gelen boş başlangıç saatlerini (15 dk adım) tek "Boş" aralıkta birleştirir. */
export function freeRanges(slots: readonly string[], duration: number): FreeRange[] {
  const out: FreeRange[] = [];
  for (const sl of [...slots].sort()) {
    const m = minOfDay(sl);
    const last = out[out.length - 1];
    if (last && m <= last.end - duration + 15) {
      last.end = m + duration;
      last.slots.push(sl);
    } else out.push({ start: m, end: m + duration, slots: [sl] });
  }
  return out;
}

/** Aralıkta dokunulan dakikadan önceki en yakın geçerli başlangıç. */
export function pickSlot(f: FreeRange, atMin: number): string {
  let best = f.slots[0] as string;
  for (const sl of f.slots) if (minOfDay(sl) <= atMin) best = sl;
  return best;
}

/** Bir günün uygun olmayan aralıkları (gün içindeki boşluklar), [from,to] dakika. */
export function offRanges(
  avail: readonly AvailRow[],
  weekday: number,
  from: number,
  to: number,
): { start: number; end: number }[] {
  const av = avail
    .filter((r) => r.weekday === weekday)
    .map((r) => ({ s: hhmmToMin(r.start), e: hhmmToMin(r.end) }))
    .sort((a, b) => a.s - b.s);
  if (!av.length) return [];
  const out: { start: number; end: number }[] = [];
  let cur = from;
  for (const r of av) {
    if (r.s > cur) out.push({ start: cur, end: r.s });
    cur = Math.max(cur, r.e);
  }
  if (cur < to) out.push({ start: cur, end: to });
  return out;
}

/** Çizelgenin saat aralığı: en az 09–18, uygun saatler ve görüşmeleri kapsar. */
export function gridHours(points: readonly number[]): { from: number; to: number } {
  return {
    from: Math.floor(Math.min(9 * 60, ...points) / 60),
    to: Math.min(24, Math.ceil(Math.max(18 * 60, ...points) / 60)),
  };
}
