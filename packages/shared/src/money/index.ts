/**
 * Para hesapları.
 *
 * - Tüm tutarlar KURUŞ cinsinden tam sayıdır (kayan nokta yok, yuvarlama hatası yok).
 * - Oranlar baz puan (bp) cinsindendir: 10000 bp = %100, 2000 bp = %20.
 * - Fiyatlar ve paylaşım oranları koda yazılmaz; tarihli `price_lists` ve
 *   `revenue_splits` kayıtlarından `pickEffective` ile seçilir.
 */
import { z } from 'zod';

export const Kurus = z.number().int().nonnegative();
export const BasisPoints = z.number().int().min(0).max(10_000);

export interface EffectiveDated {
  validFrom: string;
  validTo?: string | null;
}

/** Bir an için geçerli kaydı seçer; birden çoksa en son başlayan kazanır. */
export function pickEffective<T extends EffectiveDated>(
  rows: readonly T[],
  at: Date,
): T | undefined {
  const t = at.getTime();
  let best: T | undefined;
  for (const r of rows) {
    const from = Date.parse(r.validFrom);
    const to = r.validTo ? Date.parse(r.validTo) : Number.POSITIVE_INFINITY;
    if (from > t || t >= to) continue;
    if (!best || from > Date.parse(best.validFrom)) best = r;
  }
  return best;
}

/** Paylaşımın neyin üzerinden yapılacağı; yöneticinin seçtiği bir ayar. */
export const SPLIT_BASES = ['gross', 'net_of_vat', 'net_of_vat_and_fees'] as const;
export type SplitBasis = (typeof SPLIT_BASES)[number];

export const RevenueSplitInput = z.object({
  /** Danışanın ödediği, KDV dahil tutar. */
  grossKurus: Kurus,
  vatRateBp: BasisPoints,
  /** Ödeme kuruluşunun yüzde komisyonu. */
  paymentFeeBp: BasisPoints,
  /** Ödeme kuruluşunun işlem başına sabit ücreti. */
  paymentFeeFixedKurus: Kurus,
  /** Uzmanın payı. Platform payı = kalan. */
  expertShareBp: BasisPoints,
  basis: z.enum(SPLIT_BASES),
});
export type RevenueSplitInput = z.infer<typeof RevenueSplitInput>;

export interface RevenueSplit {
  grossKurus: number;
  vatKurus: number;
  paymentFeeKurus: number;
  /** Paylaştırılan tutar (seçilen esasa göre). */
  baseKurus: number;
  expertKurus: number;
  /** Platformun payı; kuruş yuvarlama artığı da buraya yazılır. */
  platformKurus: number;
}

/** Tam sayı bölme, yarım yukarı yuvarlama (negatif girdi yok). */
function divRound(a: number, b: number): number {
  return Math.floor((a * 2 + b) / (b * 2));
}

/**
 * Bir ödemenin uzman ve platform arasında paylaşımı.
 *
 * Uzman payı aşağı yuvarlanır, kuruş artığı platformda kalır; böylece
 * toplam her zaman tutar ve platform hiçbir zaman eksiye düşmez.
 * Seçilen esasa göre KDV ve/veya ödeme komisyonu paylaştırmadan önce düşülür;
 * düşülmeyenler platform payından karşılanır.
 */
export function computeRevenueSplit(input: RevenueSplitInput): RevenueSplit {
  const i = RevenueSplitInput.parse(input);
  // KDV dahil fiyattan KDV: brüt * oran / (1 + oran)
  const vatKurus = divRound(i.grossKurus * i.vatRateBp, 10_000 + i.vatRateBp);
  const paymentFeeKurus = Math.min(
    i.grossKurus,
    divRound(i.grossKurus * i.paymentFeeBp, 10_000) + i.paymentFeeFixedKurus,
  );

  let baseKurus = i.grossKurus;
  if (i.basis !== 'gross') baseKurus -= vatKurus;
  if (i.basis === 'net_of_vat_and_fees') baseKurus -= paymentFeeKurus;
  baseKurus = Math.max(0, baseKurus);

  const expertKurus = Math.floor((baseKurus * i.expertShareBp) / 10_000);
  return {
    grossKurus: i.grossKurus,
    vatKurus,
    paymentFeeKurus,
    baseKurus,
    expertKurus,
    platformKurus: baseKurus - expertKurus,
  };
}

/** Kuruşu kullanıcıya gösterilecek TL metnine çevirir: 145050 → "1.450,50 ₺". */
export function formatTry(kurus: number): string {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(kurus / 100);
}
