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
  /** Yüz yüze randevuda görüntülü görüşme yok. */
  mode?: 'online' | 'in_person';
  /** Uzman klinikten mi bağlanıyor (oda yoksa boş). */
  onsite?: boolean | null;
  /** Odanın adı (danışana yalnız yüz yüzede gösterilir). */
  room?: { name: string } | null;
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
 * Geçmişe düşen ya da iptal edilen randevu için kurulmaz. Metin nötr: uzman ya da
 * danışan adı, klinik bilgisi yok (kilit ekranında görünür). Danışan ve uzman için aynı.
 * offsets randevunun kliniğine göre değişebilir (fonksiyon olarak verilir).
 */
export function apptReminderPlan<A extends Pick<Appt, 'id' | 'starts_at' | 'status'>>(
  list: readonly A[],
  offsets: readonly number[] | ((a: A) => readonly number[]),
  now: Date,
  max = 12,
): ApptReminder[] {
  const out: ApptReminder[] = [];
  for (const a of list) {
    if (a.status !== 'scheduled') continue;
    const start = new Date(a.starts_at).getTime();
    // Aynı dakika iki kez yazılmışsa tek hatırlatma kurulur.
    for (const m of new Set(typeof offsets === 'function' ? offsets(a) : offsets)) {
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

// ---------------------------------------------------------------- ajanda (ortak mantık shared'da)

export {
  type AvailRow,
  type DayLoad,
  dayKey,
  dayLoad,
  isoWeekday,
  type LoadLevel,
  nextDays,
} from '@imustro/shared';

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

/** "40 dakika sonra", "3 saat sonra", "yarın", "5 gün sonra". */
export function untilText(iso: string, now = new Date()): string {
  const m = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  if (m <= 0) return 'şimdi';
  if (m < 60) return `${m} dakika sonra`;
  const d = new Date(iso);
  const dayDiff = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86_400_000,
  );
  if (dayDiff === 0) return `${Math.floor(m / 60)} saat sonra`;
  if (dayDiff === 1) return 'yarın';
  return `${dayDiff} gün sonra`;
}

/** "az önce", "1 saat önce", "dün", "3 gün önce". */
export function agoText(iso: string, now = new Date()): string {
  const m = Math.round((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (m < 2) return 'az önce';
  if (m < 60) return `${m} dakika önce`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} saat önce`;
  const d = Math.floor(m / (24 * 60));
  return d === 1 ? 'dün' : `${d} gün önce`;
}
