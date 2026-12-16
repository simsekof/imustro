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
