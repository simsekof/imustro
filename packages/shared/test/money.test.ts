import { describe, expect, it } from 'vitest';
import { computeRevenueSplit, formatTry, pickEffective } from '../src/index.js';

const base = {
  grossKurus: 120_000, // 1.200,00 TL, KDV dahil
  vatRateBp: 2000,
  paymentFeeBp: 300,
  paymentFeeFixedKurus: 25,
  expertShareBp: 5000,
} as const;

describe('gelir paylaşımı', () => {
  it('net (KDV ve komisyon sonrası) üzerinden 50/50', () => {
    const s = computeRevenueSplit({ ...base, basis: 'net_of_vat_and_fees' });
    expect(s.vatKurus).toBe(20_000);
    expect(s.paymentFeeKurus).toBe(3_625);
    expect(s.baseKurus).toBe(96_375);
    expect(s.expertKurus).toBe(48_187);
    expect(s.platformKurus).toBe(48_188); // kuruş artığı platformda
    expect(s.expertKurus + s.platformKurus).toBe(s.baseKurus);
  });

  it('brüt üzerinden', () => {
    const s = computeRevenueSplit({ ...base, basis: 'gross', expertShareBp: 6000 });
    expect(s.baseKurus).toBe(120_000);
    expect(s.expertKurus).toBe(72_000);
  });

  it('sıfır tutarda (ücretsiz ön görüşme) her şey sıfır', () => {
    const s = computeRevenueSplit({
      ...base,
      grossKurus: 0,
      paymentFeeFixedKurus: 0,
      basis: 'net_of_vat_and_fees',
    });
    expect(s).toMatchObject({ baseKurus: 0, expertKurus: 0, platformKurus: 0 });
  });

  it('geçersiz oran reddedilir', () => {
    expect(() => computeRevenueSplit({ ...base, expertShareBp: 12_000, basis: 'gross' })).toThrow();
  });

  it('her tutar ve oranda toplam korunur', () => {
    for (let gross = 0; gross < 50_000; gross += 997) {
      for (const share of [0, 3333, 5000, 6667, 10_000]) {
        const s = computeRevenueSplit({
          ...base,
          grossKurus: gross,
          expertShareBp: share,
          basis: 'net_of_vat_and_fees',
        });
        expect(s.expertKurus + s.platformKurus).toBe(s.baseKurus);
        expect(s.platformKurus).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('tarihli kayıt seçimi', () => {
  it('geçerli en yeni kaydı seçer', () => {
    const rows = [
      { id: 'a', validFrom: '2027-01-01T00:00:00Z' },
      { id: 'b', validFrom: '2027-02-01T00:00:00Z' },
      { id: 'c', validFrom: '2027-03-01T00:00:00Z' },
    ];
    expect(pickEffective(rows, new Date('2027-02-10T00:00:00Z'))?.id).toBe('b');
    expect(pickEffective(rows, new Date('2026-12-31T00:00:00Z'))).toBeUndefined();
  });
});

it('TL biçimi', () => {
  expect(formatTry(145_050)).toMatch(/1\.450,50/);
});
