import { describe, expect, it } from 'vitest';
import {
  dayLoad,
  freeRanges,
  gridHours,
  offRanges,
  pickSlot,
  weekStart,
} from '../src/domain/agenda.js';

const at = (h: number, m = 0, d = 18) => new Date(2026, 11, d, h, m).toISOString();

describe('ajanda', () => {
  it('doluluk uygun saate göre', () => {
    const d = new Date(2026, 11, 18); // Cuma
    const l = dayLoad(
      d,
      [
        { starts_at: at(10), duration_min: 50, status: 'scheduled' },
        { starts_at: at(11), duration_min: 50, status: 'scheduled' },
        { starts_at: at(12), duration_min: 50, status: 'cancelled' },
      ],
      [{ weekday: 5, start: '09:00', end: '13:00' }],
    );
    expect([l.count, l.bookedMin, l.capacityMin, l.level]).toEqual([2, 100, 240, 'busy']);
  });
  it('boş saatleri aralıkta birleştirir ve dokunulan yere oturtur', () => {
    const r = freeRanges([at(9), at(9, 15), at(9, 30), at(14)], 50);
    expect(r.map((x) => [x.start, x.end])).toEqual([
      [540, 620],
      [840, 890],
    ]);
    expect(pickSlot(r[0] as never, 560)).toBe(at(9, 15));
  });
  it('öğle arası uygun değil', () => {
    const off = offRanges(
      [
        { weekday: 1, start: '09:00', end: '12:00' },
        { weekday: 1, start: '13:00', end: '17:00' },
      ],
      1,
      540,
      1080,
    );
    expect(off).toEqual([
      { start: 720, end: 780 },
      { start: 1020, end: 1080 },
    ]);
    expect(gridHours([7 * 60, 20 * 60 + 30])).toEqual({ from: 7, to: 21 });
  });
  it('hafta pazartesi başlar', () => {
    expect(weekStart(new Date(2026, 11, 20)).getDate()).toBe(14);
  });
});
