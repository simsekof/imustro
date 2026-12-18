import { describe, expect, it } from 'vitest';
import { type ExpertReport, occupancy, rangeOf, totals } from '../src/lib/reports';

const row = (p: Partial<ExpertReport>): ExpertReport => ({
  expert_id: 'e',
  name: 'Uzman',
  available_min: 0,
  booked_min: 0,
  completed: 0,
  no_show: 0,
  cancelled: 0,
  scheduled: 0,
  clients: 0,
  paid_kurus: 0,
  pending_kurus: 0,
  ...p,
});

describe('rapor', () => {
  it('doluluk: uygun saat yoksa boş, varsa yüzde (en çok 100)', () => {
    expect(occupancy(row({}))).toBeNull();
    expect(occupancy(row({ available_min: 600, booked_min: 150 }))).toBe(25);
    expect(occupancy(row({ available_min: 100, booked_min: 300 }))).toBe(100);
  });
  it('toplamlar ve oranlar', () => {
    const t = totals([
      row({
        completed: 8,
        no_show: 2,
        cancelled: 1,
        available_min: 1000,
        booked_min: 500,
        paid_kurus: 100,
      }),
      row({ completed: 0, scheduled: 4, pending_kurus: 50 }),
    ]);
    expect(t.completed).toBe(8);
    expect(t.noShowRate).toBe(20);
    expect(t.cancelRate).toBe(7);
    expect(t.occupancy).toBe(50);
    expect(t.paid).toBe(100);
    expect(t.pending).toBe(50);
  });
  it('hazır tarih aralıkları', () => {
    const now = new Date(2027, 0, 15);
    expect(rangeOf('this_month', now)).toEqual(['2027-01-01', '2027-01-31']);
    expect(rangeOf('last_month', now)).toEqual(['2026-12-01', '2026-12-31']);
    expect(rangeOf('last_3', now)).toEqual(['2026-11-01', '2027-01-31']);
    expect(rangeOf('this_year', now)).toEqual(['2027-01-01', '2027-12-31']);
  });
});
