import { describe, expect, it } from 'vitest';
import {
  agoText,
  apptReminderPlan,
  dayLoad,
  fmtDuration,
  groupByDay,
  hourBuckets,
  initials,
  nextScheduled,
  untilText,
} from '../src/lib/apptLogic';

const now = new Date('2026-12-17T09:00:00');
const at = (h: number, d = 18) =>
  new Date(`2026-12-${d}T${String(h).padStart(2, '0')}:00:00`).toISOString();

describe('randevu hatırlatmaları', () => {
  it('geçmiş zamanlı ve iptal edilen için kurulmaz; metin nötr', () => {
    const plan = apptReminderPlan(
      [
        { id: 'a', starts_at: at(14), status: 'scheduled' },
        { id: 'b', starts_at: at(14, 19), status: 'cancelled' },
        { id: 'c', starts_at: at(9, 17), status: 'scheduled' },
      ],
      [1440, 15],
      now,
    );
    expect(plan.map((p) => p.id)).toEqual(['a-1440', 'a-15']);
    expect(plan[0]?.body).toContain('Yaklaşan görüşmen');
  });
  it('kliniğe göre farklı zamanlar; aynı dakika bir kez', () => {
    const plan = apptReminderPlan(
      [
        { id: 'a', ws: 'k1', starts_at: at(14), status: 'scheduled' as const },
        { id: 'b', ws: 'k2', starts_at: at(16), status: 'scheduled' as const },
      ],
      (a) => (a.ws === 'k1' ? [60, 60] : [120]),
      now,
    );
    expect(plan.map((p) => p.id)).toEqual(['a-60', 'b-120']);
    expect(plan.every((p) => !/k1|k2/.test(p.body))).toBe(true);
  });
  it('en fazla N bildirim', () => {
    const list = Array.from({ length: 10 }, (_, i) => ({
      id: `x${i}`,
      starts_at: at(10 + i),
      status: 'scheduled' as const,
    }));
    expect(apptReminderPlan(list, [1440, 15], now, 5)).toHaveLength(5);
  });
});

describe('saat gruplama ve sıradaki', () => {
  it('güne göre gruplar', () => {
    const g = groupByDay([at(10), at(11), at(10, 19)]);
    expect(g.map((x) => x.slots.length)).toEqual([2, 1]);
  });
  it('sıradaki planlanmış görüşme', () => {
    const base = {
      workspace_id: 'w',
      expert_id: 'e',
      client_id: 'c',
      client: null,
      expert: null,
      events: [],
    };
    const n = nextScheduled(
      [
        { ...base, id: '1', starts_at: at(8, 17), duration_min: 30, status: 'scheduled' },
        { ...base, id: '2', starts_at: at(12), duration_min: 30, status: 'cancelled' },
        { ...base, id: '3', starts_at: at(13), duration_min: 30, status: 'scheduled' },
      ],
      now,
    );
    expect(n?.id).toBe('3');
  });
});

describe('ajanda', () => {
  const base = { duration_min: 50, status: 'scheduled' as const };
  it('doluluk: uygun saate göre oran', () => {
    const d = new Date('2026-12-18T00:00:00'); // Cuma = 5
    const appts = [
      { ...base, starts_at: at(10) },
      { ...base, starts_at: at(11) },
      { ...base, starts_at: at(12), status: 'cancelled' as const },
    ];
    const l = dayLoad(d, appts, [{ weekday: 5, start: '09:00', end: '13:00' }]);
    expect([l.count, l.bookedMin, l.capacityMin, l.level]).toEqual([2, 100, 240, 'busy']);
    expect(dayLoad(d, [], []).level).toBe('free');
  });
  it('saat saat gruplar', () => {
    const b = hourBuckets([{ starts_at: at(10) }], [at(9), at(10), at(14)]);
    expect(b.map((x) => [x.hour, x.appts.length, x.slots.length])).toEqual([
      [9, 0, 1],
      [10, 1, 1],
      [14, 0, 1],
    ]);
  });
  it('baş harfler ve süre', () => {
    expect(initials('ayşe nur yılmaz')).toBe('AN');
    expect(fmtDuration(130)).toBe('2 sa 10 dk');
  });
});

describe('zaman metinleri', () => {
  it('sonra / önce', () => {
    const n = new Date('2026-12-17T13:20:00');
    expect(untilText('2026-12-17T14:00:00', n)).toBe('40 dakika sonra');
    expect(untilText('2026-12-18T10:00:00', n)).toBe('yarın');
    expect(agoText('2026-12-17T12:10:00', n)).toBe('1 saat önce');
    expect(agoText('2026-12-16T10:00:00', n)).toBe('dün');
  });
});
