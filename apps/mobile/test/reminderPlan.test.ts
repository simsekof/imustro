import { describe, expect, it } from 'vitest';
import { planReminders } from '../src/lib/reminderPlan';

// 2026-12-14 Pazartesi, saat 10:00 (yerel).
const now = new Date(2026, 11, 14, 10, 0);

describe('hatırlatma planı', () => {
  it('her gün: aynı günün hatırlatmaları tek bildirimde birleşir', () => {
    const plan = planReminders(
      [
        { assignmentId: 'a', reminder: { mode: 'daily', time: '20:00' }, lastEntry: null },
        { assignmentId: 'b', reminder: { mode: 'daily', time: '19:30' }, lastEntry: null },
      ],
      { now, days: 3, maxPerDay: 1 },
    );
    expect(plan).toHaveLength(3);
    expect(plan[0]?.at.getHours()).toBe(19);
    expect(plan[0]?.body).toContain('2 kısa egzersiz');
    expect(plan[0]?.body).not.toContain('a'.repeat(3));
  });
  it('bugün doldurulduysa bugün hatırlatılmaz; saati geçmişse de', () => {
    const filled = planReminders(
      [
        {
          assignmentId: 'a',
          reminder: { mode: 'daily', time: '20:00' },
          lastEntry: new Date(2026, 11, 14, 9).toISOString(),
        },
      ],
      { now, days: 2, maxPerDay: 1 },
    );
    expect(filled.map((p) => p.day)).toEqual(['2026-12-15']);
    const late = planReminders(
      [{ assignmentId: 'a', reminder: { mode: 'daily', time: '08:00' }, lastEntry: null }],
      { now, days: 1, maxPerDay: 1 },
    );
    expect(late).toEqual([]);
  });
  it('belirli günler, kapalı, seanstan sonra ve günlük sınır 0', () => {
    const plan = planReminders(
      [
        {
          assignmentId: 'a',
          reminder: { mode: 'weekdays', time: '20:00', days: [1, 3] },
          lastEntry: null,
        },
      ],
      { now, days: 7, maxPerDay: 1 },
    );
    expect(plan.map((p) => p.day)).toEqual(['2026-12-14', '2026-12-16']);
    expect(
      planReminders(
        [
          { assignmentId: 'a', reminder: { mode: 'none' }, lastEntry: null },
          {
            assignmentId: 'b',
            reminder: { mode: 'after_session', time: '10:00', afterDays: 2 },
            lastEntry: null,
          },
        ],
        { now, maxPerDay: 1 },
      ),
    ).toEqual([]);
    expect(
      planReminders(
        [{ assignmentId: 'a', reminder: { mode: 'daily', time: '20:00' }, lastEntry: null }],
        {
          now,
          maxPerDay: 0,
        },
      ),
    ).toEqual([]);
  });
});

describe('sessiz saatler', () => {
  it('sabah sessizliğe düşen hatırlatma bitişe, akşam düşen başlangıçtan önceye alınır', async () => {
    const { quietShift } = await import('../src/lib/reminderPlan');
    const q = { start: '22:00', end: '08:00' };
    expect(quietShift('07:00', q)).toBe('08:00');
    expect(quietShift('23:15', q)).toBe('21:30');
    expect(quietShift('20:00', q)).toBe('20:00');
    expect(quietShift('07:00')).toBe('07:00');
  });
});
