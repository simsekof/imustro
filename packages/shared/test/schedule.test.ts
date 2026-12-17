import { describe, expect, it } from 'vitest';
import { addDays, daysLate, isDue, nextDueDay } from '../src/index.js';

// Aynı örnekler supabase/tests/20_tests.sql içinde internal.next_due_day ile sınanır.
const r = { type: 'recurring' as const, everyDays: 14, times: 3 };
describe('tekrarlı ölçek takvimi', () => {
  it('ilk ölçüm atandığı gün açık', () => {
    expect(nextDueDay(r, '2026-12-01', null, 0)).toBe('2026-12-01');
  });
  it('sonraki tarih son doldurmadan sayılır (geç doldurma)', () => {
    expect(nextDueDay(r, '2026-12-01', '2026-12-20', 1)).toBe('2027-01-03');
  });
  it('seri bitince tarih yok', () => {
    expect(nextDueDay(r, '2026-12-01', '2027-01-03', 3)).toBeNull();
  });
  it('tek seferlik', () => {
    expect(nextDueDay({ type: 'once' }, '2026-12-01', null, 0)).toBe('2026-12-01');
    expect(nextDueDay({ type: 'once' }, '2026-12-01', '2026-12-01', 1)).toBeNull();
  });
  it('gün hesabı', () => {
    expect(addDays('2026-12-25', 14)).toBe('2027-01-08');
    expect(isDue('2026-12-18', '2026-12-17')).toBe(false);
    expect(isDue('2026-12-17', '2026-12-17')).toBe(true);
    expect(daysLate('2026-12-14', '2026-12-17')).toBe(3);
    expect(daysLate('2026-12-20', '2026-12-17')).toBe(0);
  });
});
