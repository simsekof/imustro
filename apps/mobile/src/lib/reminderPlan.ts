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
 * "Seanstan sonra": haftanın açıldığı günden (seans günü ya da takvim) N gün
 * sonra bir kez; o tarihten beri kayıt varsa düşer. Tek seferlik diğer
 * bildirimler (yeni hafta, uzun süre girilmedi, egzersiz hatırlatması)
 * `extra` ile gelir ve aynı gün birleşmesine katılır.
 */
import { inQuietHours, type Reminder } from '@imustro/shared';

export interface PlanInput {
  assignmentId: string;
  reminder: Reminder | null;
  /** Bu atamanın en son kaydı (ISO), yoksa null. */
  lastEntry: string | null;
  /** "Seanstan sonra" için başlangıç: açık haftanın açıldığı an. */
  anchor?: Date | null;
}

/** Tek seferlik bildirim (yeni hafta, uzun süre girilmedi…). */
export interface OneOff {
  at: Date;
  body: string;
  /** Plan ufkunun (14 gün) ötesinde de kurulur (en çok `farDays` gün; ör. tekrarlı ölçeğin günü). */
  far?: boolean;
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
    extra?: readonly OneOff[];
    /** `far` bildirimleri için üst sınır (gün). */
    farDays?: number;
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
    let other: OneOff | null = null;
    for (const e of opts.extra ?? []) {
      if (dayKey(e.at) !== key) continue;
      const at = atTime(e.at, quietShift(hhmm(e.at), opts.quiet));
      if (at <= opts.now) continue;
      if (!other || at < other.at) other = { at, body: e.body };
    }
    for (const i of inputs) {
      const r = i.reminder;
      if (r?.mode === 'after_session' && i.anchor) {
        const due = new Date(i.anchor);
        due.setDate(due.getDate() + r.afterDays);
        if (dayKey(due) !== key) continue;
        if (i.lastEntry && new Date(i.lastEntry) >= i.anchor) continue;
        const at = atTime(d, quietShift(r.time, opts.quiet));
        if (at <= opts.now) continue;
        count++;
        if (!earliest || at < earliest) earliest = at;
        continue;
      }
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
    if (other && (!earliest || other.at < earliest)) {
      out.push({
        day: key,
        at: other.at,
        title: 'Küçük bir hatırlatma',
        body: count > 0 ? `${other.body} Bugünkü kısa egzersizin de seni bekliyor.` : other.body,
      });
    } else if (earliest)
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
  // Ufuk ötesindeki uzak tek seferlikler: günde en çok bir tane.
  const farEnd = daysLater(opts.now, opts.farDays ?? 90, '23:59');
  const horizonEnd = new Date(
    opts.now.getFullYear(),
    opts.now.getMonth(),
    opts.now.getDate() + horizon,
  );
  const seen = new Set(out.map((o) => o.day));
  for (const e of [...(opts.extra ?? [])].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!e.far || e.at < horizonEnd || e.at > farEnd) continue;
    const key = dayKey(e.at);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      day: key,
      at: atTime(e.at, quietShift(hhmm(e.at), opts.quiet)),
      title: 'Küçük bir hatırlatma',
      body: e.body,
    });
  }
  return out;
}

const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function atTime(d: Date, time: string): Date {
  const [h, m] = time.split(':').map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h ?? 20, m ?? 0);
}

/** Saat 'SS:DD' ile verilen gün + n gün sonrası. */
export function daysLater(from: Date, n: number, time: string): Date {
  return atTime(new Date(from.getFullYear(), from.getMonth(), from.getDate() + n), time);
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
