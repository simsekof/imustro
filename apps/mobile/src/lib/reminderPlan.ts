/**
 * Hatırlatma planı (saf, testli): danışanın egzersiz hatırlatmalarından
 * önümüzdeki günler için telefonda kurulacak YEREL bildirimleri çıkarır.
 *
 * Neden yerel bildirim: sunucu, push servisi ya da zamanlanmış görev gerekmez
 * (maliyet sıfır), Expo Go'da da çalışır, saat danışanın kendi saat dilimidir.
 * Uygulama her açıldığında ve form kaydedildiğinde plan yeniden kurulur:
 * bugün doldurulmuş formun bugünkü hatırlatması düşer.
 *
 * Kurallar: aynı güne düşen hatırlatmalar TEK bildirimde birleşir (en erken
 * saatte); günlük sınır (notifications.max_per_day) 0 ise hiç kurulmaz.
 * Kilit ekranında görünebileceği için metin tarafsızdır: form adı yazılmaz.
 * "Seanstan sonra" hatırlatmaları seans verisi gelince sunucudan gönderilecek.
 */
import { inQuietHours, type Reminder } from '@imustro/shared';

export interface PlanInput {
  assignmentId: string;
  reminder: Reminder | null;
  /** Bu atamanın en son kaydı (ISO), yoksa null. */
  lastEntry: string | null;
}

export interface PlannedNotification {
  /** Yerel tarih anahtarı (YYYY-MM-DD); bildirim kimliği bundan türetilir. */
  day: string;
  at: Date;
  title: string;
  body: string;
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** JavaScript: 0 = Pazar. Bizim kuralımız: 1 = Pazartesi … 7 = Pazar. */
const isoWeekday = (d: Date) => ((d.getDay() + 6) % 7) + 1;

export function planReminders(
  inputs: readonly PlanInput[],
  opts: {
    now: Date;
    days?: number;
    maxPerDay: number;
    /** Sessiz saatler ('SS:DD'); denk gelen hatırlatma bu aralığın dışına alınır. */
    quiet?: { start: string; end: string };
  },
): PlannedNotification[] {
  if (opts.maxPerDay <= 0) return [];
  const horizon = opts.days ?? 14;
  const today = dayKey(opts.now);
  const out: PlannedNotification[] = [];

  for (let k = 0; k < horizon; k++) {
    const d = new Date(opts.now.getFullYear(), opts.now.getMonth(), opts.now.getDate() + k);
    const key = dayKey(d);
    let earliest: Date | null = null;
    let count = 0;
    for (const i of inputs) {
      const r = i.reminder;
      if (!r || (r.mode !== 'daily' && r.mode !== 'weekdays')) continue;
      if (r.mode === 'weekdays' && !r.days.includes(isoWeekday(d))) continue;
      // Bugün zaten doldurduysa bugün hatırlatılmaz.
      if (key === today && i.lastEntry && dayKey(new Date(i.lastEntry)) === today) continue;
      const [h, m] = quietShift(r.time, opts.quiet).split(':').map(Number);
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h ?? 20, m ?? 0);
      if (at <= opts.now) continue;
      count++;
      if (!earliest || at < earliest) earliest = at;
    }
    if (earliest)
      out.push({
        day: key,
        at: earliest,
        title: 'Küçük bir hatırlatma',
        body:
          count > 1
            ? `Bugün için ${count} kısa egzersizin var. Birkaç dakikan olduğunda bakabilirsin.`
            : 'Bugünkü kısa egzersizin seni bekliyor. Birkaç dakikan olduğunda bakabilirsin.',
      });
  }
  return out;
}

/**
 * Sessiz saate düşen saat: sabah tarafındaysa sessizliğin bittiği saate,
 * akşam tarafındaysa başlamadan 30 dakika önceye alınır (aynı gün kalır).
 */
export function quietShift(time: string, quiet?: { start: string; end: string }): string {
  if (!quiet || !inQuietHours(time, quiet.start, quiet.end)) return time;
  if (quiet.start > quiet.end && time < quiet.end) return quiet.end;
  if (quiet.start < quiet.end) return quiet.end;
  const [h, m] = quiet.start.split(':').map(Number);
  const t = Math.max(0, (h ?? 22) * 60 + (m ?? 0) - 30);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
