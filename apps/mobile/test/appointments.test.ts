import { describe, expect, it } from 'vitest';
import { apptReminderPlan, groupByDay, nextScheduled } from '../src/lib/apptLogic';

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
