import { describe, expect, it } from 'vitest';
import { fmtKurus, waLink, waNumber } from '../src/lib/appointments';
import { can } from '../src/lib/secretary';

describe('WhatsApp numarası', () => {
  it('Türkiye numarasını ülke koduyla yazar', () => {
    expect(waNumber('0555 111 22 33')).toBe('905551112233');
    expect(waNumber('555 111 22 33')).toBe('905551112233');
    expect(waNumber('+90 (555) 111-22-33')).toBe('905551112233');
    expect(waNumber('0044 20 7946 0000')).toBe('442079460000');
  });
  it('kısa ya da boş numarayı reddeder', () => {
    expect(waNumber('123')).toBeNull();
    expect(waLink('', 'x')).toBeNull();
  });
  it('metni bağlantıya kodlar', () => {
    expect(waLink('05551112233', 'Merhaba, saat 10:00')).toBe(
      'https://wa.me/905551112233?text=Merhaba%2C%20saat%2010%3A00',
    );
  });
});

describe('ödeme', () => {
  it('kuruşu liraya çevirir', () => {
    expect(fmtKurus(150000).replace(/\s/g, ' ')).toContain('1.500');
  });
  it('sekreterin ödeme yetkisi varsayılan kapalı, diğerleri açık', () => {
    expect(can({}, 'payments')).toBe(false);
    expect(can({ payments: true }, 'payments')).toBe(true);
    expect(can({}, 'cancel')).toBe(true);
    expect(can({ cancel: false }, 'cancel')).toBe(false);
    expect(can({}, 'availability')).toBe(false);
  });
});
