import { describe, expect, it } from 'vitest';
import { connectError, elapsed, fmtShortCode, minutesLeft, safeBack } from '../src/api';

describe('görüşme yardımcıları', () => {
  it('dönüş yalnız uygulama şemalarına', () => {
    expect(safeBack('imustro://gorusme-bitti?r=1')).toBe(true);
    expect(safeBack('exp://192.168.1.61:8081/--/gorusme-bitti?r=1')).toBe(true);
    expect(safeBack('https://kotu.com')).toBe(false);
    expect(safeBack('javascript:alert(1)')).toBe(false);
  });
  it('kısa kod biçimi ve süreler', () => {
    expect(fmtShortCode('k7m2qx9p')).toBe('K7M2-QX9P');
    expect(elapsed(754_000)).toBe('12.34');
    expect(minutesLeft('2026-12-18T10:00:00Z', 50, Date.parse('2026-12-18T10:13:30Z'))).toBe(37);
  });
  it('LiveKit hataları kısa Türkçe metne çevrilir, jeton konsola yazılmaz', () => {
    const logs: string[] = [];
    const orig = console.warn;
    console.warn = (...a: unknown[]) => logs.push(a.join(' '));
    try {
      expect(
        connectError(new Error('could not establish signal connection: invalid token')),
      ).toMatch(/^Görüşme servisine şu an bağlanılamıyor/);
      expect(
        connectError(new Error('could not establish signal connection: Failed to fetch')),
      ).toMatch(/^Bağlantı kurulamadı/);
      expect(connectError('garip bir şey')).toBe('Görüşmeye bağlanılamadı. Birazdan yeniden dene.');
      connectError(new Error('invalid token eyJhbGciOiJIUzI1NiJ9abcdefghijklmnop'));
      expect(logs.join(' ')).not.toContain('eyJhbGciOiJIUzI1NiJ9abcdefghijklmnop');
    } finally {
      console.warn = orig;
    }
  });
});
