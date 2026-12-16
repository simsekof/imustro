/** Randevuların saf mantığı (testli; React Native'e bağlı değil). */

export type ApptStatus = 'scheduled' | 'cancelled' | 'completed' | 'no_show';

export interface ApptEvent {
  kind: 'created' | 'rescheduled' | 'cancelled' | 'completed' | 'no_show';
  note: string;
  actor_id: string | null;
  created_at: string;
}

export interface Appt {
  id: string;
  workspace_id: string;
  expert_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  status: ApptStatus;
  client: { display_name: string } | null;
  expert: { display_name: string } | null;
  events: ApptEvent[];
}

export const STATUS_LABEL: Record<ApptStatus, string> = {
  scheduled: 'Planlandı',
  cancelled: 'İptal edildi',
  completed: 'Yapıldı',
  no_show: 'Gelmedi',
};

const dayFmt = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
export const fmtDay = (d: Date | string) => dayFmt.format(new Date(d));
export const fmtTime = (d: Date | string) => timeFmt.format(new Date(d));

/** "Bugün 14:00", "Yarın 09:30" ya da "Cuma 12 Aralık 14:00". */
export function fmtWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  const head = diff === 0 ? 'Bugün' : diff === 1 ? 'Yarın' : fmtDay(d);
  return `${head} ${fmtTime(d)}`;
}

export const nextScheduled = (list: readonly Appt[], now = new Date()) =>
  list.find(
    (a) =>
      a.status === 'scheduled' &&
      new Date(a.starts_at).getTime() + a.duration_min * 60_000 > now.getTime(),
  ) ?? null;

const shortFmt = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
/** "17 Ara 14:00": widget ve bildirim için (bayatlamayan, kişisel bilgi yok). */
export const fmtShort = (iso: string) => shortFmt.format(new Date(iso));

export interface ApptReminder {
  id: string;
  at: Date;
  body: string;
}

/**
 * Yaklaşan görüşmeler için yerel hatırlatmalar (ayar: sessions.reminder_offsets_minutes).
 * Geçmişe düşen ya da iptal edilen randevu için kurulmaz. Metin nötr: uzman adı yok.
 */
export function apptReminderPlan(
  list: readonly Pick<Appt, 'id' | 'starts_at' | 'status'>[],
  offsets: readonly number[],
  now: Date,
  max = 12,
): ApptReminder[] {
  const out: ApptReminder[] = [];
  for (const a of list) {
    if (a.status !== 'scheduled') continue;
    const start = new Date(a.starts_at).getTime();
    for (const m of offsets) {
      const at = new Date(start - m * 60_000);
      if (at.getTime() <= now.getTime()) continue;
      const when = m >= 1440 ? fmtShort(a.starts_at) : `${fmtTime(a.starts_at)}`;
      out.push({
        id: `${a.id}-${m}`,
        at,
        body: m >= 1440 ? `Yaklaşan görüşmen: ${when}` : `Görüşmen birazdan başlıyor (${when}).`,
      });
    }
  }
  return out.sort((x, y) => x.at.getTime() - y.at.getTime()).slice(0, max);
}

/** Saatleri güne göre gruplar (yerel takvim günü). */
export function groupByDay(
  slots: readonly string[],
): { day: string; label: string; slots: string[] }[] {
  const m = new Map<string, { day: string; label: string; slots: string[] }>();
  for (const s of slots) {
    const d = new Date(s);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const g = m.get(key) ?? { day: key, label: fmtDay(d), slots: [] };
    g.slots.push(s);
    m.set(key, g);
  }
  return [...m.values()];
}

// ---------------------------------------------------------------- ajanda

export interface AvailRow {
  weekday: number;
  start: string;
  end: string;
}

/** Pazartesi = 1 … Pazar = 7 (veritabanıyla aynı). */
export const isoWeekday = (d: Date) => ((d.getDay() + 6) % 7) + 1;

export const dayKey = (d: Date | string) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
};

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export type LoadLevel = 'free' | 'light' | 'busy' | 'full';

export interface DayLoad {
  key: string;
  date: Date;
  count: number;
  bookedMin: number;
  capacityMin: number;
  level: LoadLevel;
}

/**
 * Günün doluluğu: dolu dakika / uygun saatlerdeki dakika. Uygun saat
 * girilmemişse görüşme sayısına göre (6 görüşme = dolu) kabaca hesaplanır.
 */
export function dayLoad(
  date: Date,
  appts: readonly Pick<Appt, 'starts_at' | 'duration_min' | 'status'>[],
  avail: readonly AvailRow[],
): DayLoad {
  const key = dayKey(date);
  const mine = appts.filter((a) => a.status !== 'cancelled' && dayKey(a.starts_at) === key);
  const bookedMin = mine.reduce((s, a) => s + a.duration_min, 0);
  const wd = isoWeekday(date);
  const capacityMin = avail
    .filter((r) => r.weekday === wd)
    .reduce((s, r) => s + Math.max(0, minutes(r.end) - minutes(r.start)), 0);
  const ratio = capacityMin > 0 ? bookedMin / capacityMin : Math.min(1, mine.length / 6);
  const level: LoadLevel =
    mine.length === 0 ? 'free' : ratio < 0.4 ? 'light' : ratio < 0.8 ? 'busy' : 'full';
  return { key, date, count: mine.length, bookedMin, capacityMin, level };
}

export function nextDays(from: Date, n: number): Date[] {
  const d0 = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  return Array.from(
    { length: n },
    (_, i) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i),
  );
}

/** Bir günü saat saat: o saatte başlayan görüşmeler ve boş başlangıç saatleri. */
export function hourBuckets<T extends Pick<Appt, 'starts_at'>>(
  appts: readonly T[],
  slots: readonly string[] = [],
): { hour: number; appts: T[]; slots: string[] }[] {
  const m = new Map<number, { hour: number; appts: T[]; slots: string[] }>();
  const get = (h: number) => {
    const b = m.get(h) ?? { hour: h, appts: [], slots: [] };
    m.set(h, b);
    return b;
  };
  for (const a of appts) get(new Date(a.starts_at).getHours()).appts.push(a);
  for (const s of slots) get(new Date(s).getHours()).slots.push(s);
  return [...m.values()].sort((a, b) => a.hour - b.hour);
}

export const fmtDuration = (min: number) =>
  min < 60
    ? `${min} dk`
    : min % 60 === 0
      ? `${min / 60} sa`
      : `${Math.floor(min / 60)} sa ${min % 60} dk`;

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toLocaleUpperCase('tr') ?? '')
    .join('') || '?';
