/**
 * Program ilerleme kuralları (saf fonksiyonlar).
 *
 * Karar: uzman haftalık seanstan sonra haftanın hedeflerinin karşılanıp
 * karşılanmadığını işaretler. Karşılanmadıysa hafta tekrarlanır ve program
 * uzar. İlk N tekrar ücretsizdir (N = ayar: enrollment.free_week_repeats),
 * sonrakiler ücretlidir (fiyat: price_lists, "extra_week" kalemi).
 */
export interface WeekOutcomeInput {
  goalsMet: boolean;
  /** Bu kayıtta (tüm program boyunca) şimdiye kadar yapılmış tekrar sayısı. */
  repeatsUsed: number;
  /** Ayar: ücretsiz tekrar hakkı. */
  freeRepeats: number;
  /** Mevcut hafta sırası (1'den başlar) ve modüldeki son hafta. */
  weekIndex: number;
  lastWeekIndex: number;
}

export type WeekOutcome =
  | { kind: 'advance'; nextWeekIndex: number }
  | { kind: 'program_complete' }
  | { kind: 'repeat'; paid: boolean; repeatsUsedAfter: number };

export function decideWeekOutcome(i: WeekOutcomeInput): WeekOutcome {
  if (!Number.isInteger(i.repeatsUsed) || i.repeatsUsed < 0)
    throw new Error('repeatsUsed geçersiz');
  if (!Number.isInteger(i.freeRepeats) || i.freeRepeats < 0)
    throw new Error('freeRepeats geçersiz');
  if (i.weekIndex < 1 || i.weekIndex > i.lastWeekIndex) throw new Error('weekIndex aralık dışında');

  if (i.goalsMet) {
    return i.weekIndex === i.lastWeekIndex
      ? { kind: 'program_complete' }
      : { kind: 'advance', nextWeekIndex: i.weekIndex + 1 };
  }
  return {
    kind: 'repeat',
    paid: i.repeatsUsed >= i.freeRepeats,
    repeatsUsedAfter: i.repeatsUsed + 1,
  };
}
