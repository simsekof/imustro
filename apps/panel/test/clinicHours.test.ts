import { describe, expect, it } from 'vitest';
import { closedRanges, outsideClinic } from '../src/lib/clinicHours';

const H = [{ weekday: 1, start: '09:00', end: '19:00' }];

describe('clinic hours', () => {
  it('saat yoksa kapalı aralık ve taşma yok', () => {
    expect(closedRanges([], 1, 480, 1200)).toEqual([]);
    expect(outsideClinic([], { weekday: 1, start: '06:00', end: '23:00' })).toBe(false);
  });
  it('açık saatlerin dışı kapalı', () => {
    expect(closedRanges(H, 1, 480, 1260)).toEqual([
      { start: 480, end: 540 },
      { start: 1140, end: 1260 },
    ]);
  });
  it('o gün satır yoksa bütün gün kapalı', () => {
    expect(closedRanges(H, 7, 480, 1260)).toEqual([{ start: 480, end: 1260 }]);
  });
  it('taşan aralık yakalanır', () => {
    expect(outsideClinic(H, { weekday: 1, start: '10:00', end: '18:00' })).toBe(false);
    expect(outsideClinic(H, { weekday: 1, start: '18:00', end: '20:00' })).toBe(true);
    expect(outsideClinic(H, { weekday: 6, start: '10:00', end: '12:00' })).toBe(true);
  });
});
