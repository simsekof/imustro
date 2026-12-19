import { describe, expect, it } from 'vitest';
import { embedAllowed } from '../src/lib/publicBooking';

describe('embedAllowed', () => {
  it('gömülü değilse her zaman açılır', () => {
    expect(embedAllowed('', null)).toBe(true);
  });
  it('liste boşsa ya da üst site bilinmiyorsa gömülemez', () => {
    expect(embedAllowed('', 'klinigim.com')).toBe(false);
    expect(embedAllowed('klinigim.com', '')).toBe(false);
  });
  it('adres biçimleri temizlenir, tam alan adı eşleşmesi aranır', () => {
    const sites = 'https://www.Klinigim.com/randevu, klinigim.com';
    expect(embedAllowed(sites, 'www.klinigim.com')).toBe(true);
    expect(embedAllowed(sites, 'klinigim.com')).toBe(true);
    expect(embedAllowed(sites, 'kotu-klinigim.com')).toBe(false);
  });
});
