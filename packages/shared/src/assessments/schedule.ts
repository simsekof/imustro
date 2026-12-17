/**
 * Tekrarlı ölçek takvimi. Sonraki ölçüm günü = SON DOLDURMA GÜNÜ + aralık
 * (atama tarihinden değil: geç doldurulan ölçümden hemen sonra yenisi gelmez).
 * Günler takvim günüdür ('YYYY-MM-DD', danışanın saat diliminde). Aynı kural
 * veritabanında internal.next_due_day; iki taraf aynı örneklerle sınanır.
 * Yalnız ölçekler (purpose = 'assessment') için; egzersiz/form atamaları serbest.
 */
export type AssignmentSchedule =
  | { type: 'once' }
  | { type: 'recurring'; everyDays: number; times: number };

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Sonraki ölçüm günü; seri bittiyse null. İlk ölçüm atandığı gün açıktır. */
export function nextDueDay(
  schedule: AssignmentSchedule,
  createdDay: string,
  lastDay: string | null,
  done: number,
): string | null {
  if (schedule.type === 'once') return done >= 1 ? null : createdDay;
  if (done >= schedule.times) return null;
  if (done === 0 || !lastDay) return createdDay;
  return addDays(lastDay, schedule.everyDays);
}

/** Bugün (danışanın saat diliminde) doldurulabilir mi? */
export const isDue = (due: string | null, today: string) => due !== null && due <= today;

/** Gecikme günü (0 = zamanında ya da henüz gelmedi). */
export function daysLate(due: string | null, today: string): number {
  if (!due || due >= today) return 0;
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000,
  );
}
