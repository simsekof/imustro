import { describe, expect, it } from 'vitest';
import type { ModuleRow, WeekRow } from '../src/lib/contentTree';
import {
  columns,
  dayLabel,
  flattenWeeks,
  progress,
  splitWeeks,
  weekState,
} from '../src/lib/programView';

const page = (id: string, position: number, day_id: string | null = null) => ({
  id,
  position,
  title: id,
  day_id,
  required: true,
  hidden_by_default: false,
});
const week = (
  id: string,
  position: number,
  pages = [] as ReturnType<typeof page>[],
  days = [] as WeekRow['days'],
): WeekRow => ({
  id,
  position,
  title: '',
  days,
  pages,
});
const mod = (id: string, position: number, weeks: WeekRow[]): ModuleRow => ({
  id,
  position,
  code: id,
  title: id,
  weeks,
});

describe('program görünümü', () => {
  it('günün adı', () => {
    expect(dayLabel({ offset_days: 0, position: 1, title: '' })).toBe('Seans günü');
    expect(dayLabel({ offset_days: 3, position: 2, title: '' })).toBe('3. gün');
    expect(dayLabel({ offset_days: null, position: 2, title: '' })).toBe('Gün 2');
    expect(dayLabel({ offset_days: 1, position: 2, title: 'Pazartesi' })).toBe('Pazartesi');
  });

  it('haftalar bölüm sırasıyla numaralanır', () => {
    const m = [mod('b', 2, [week('w3', 1)]), mod('a', 1, [week('w2', 2), week('w1', 1)])];
    expect(flattenWeeks(m).map((f) => `${f.number}:${f.week.id}`)).toEqual([
      '1:w1',
      '2:w2',
      '3:w3',
    ]);
  });

  it('haftanın durumu', () => {
    const counts = new Map([['p1', 2]]);
    expect(weekState(week('w', 1), counts)).toBe('empty');
    expect(weekState(week('w', 1, [page('p1', 1), page('p2', 2)]), counts)).toBe('partial');
    expect(weekState(week('w', 1, [page('p1', 1)]), counts)).toBe('done');
    expect(progress([mod('a', 1, [week('w', 1, [page('p1', 1)]), week('x', 2)])], counts)).toEqual({
      weeks: 2,
      done: 1,
      empty: 1,
    });
  });

  it('haftalar bölümlere eşit bölünür', () => {
    expect(splitWeeks(12, 2)).toEqual([6, 6]);
    expect(splitWeeks(7, 2)).toEqual([4, 3]);
    expect(splitWeeks(2, 5)).toEqual([1, 1]);
  });

  it('ekranlar gün sütunlarına dağılır', () => {
    const days = [
      { id: 'd2', position: 2, title: '', offset_days: 3 },
      { id: 'd1', position: 1, title: '', offset_days: 0 },
    ];
    const w = week('w', 1, [page('a', 1, 'd2'), page('b', 1, 'd1'), page('c', 1)], days);
    expect(
      columns(w).map((c) => `${c.day?.id ?? '-'}:${c.pages.map((p) => p.id).join('')}`),
    ).toEqual(['-:c', 'd1:b', 'd2:a']);
    expect(columns(week('w', 1)).length).toBe(1);
  });
});
