import { describe, expect, it } from 'vitest';
import {
  blockProblem,
  countTree,
  emptyProps,
  groupPages,
  type ModuleRow,
  nextPosition,
  publishBlockers,
  uniqueCode,
  type WeekRow,
} from '../src/lib/contentTree';

const page = (id: string, position: number, day_id: string | null = null) => ({
  id,
  position,
  title: id,
  day_id,
  required: true,
  hidden_by_default: false,
});
const week: WeekRow = {
  id: 'w',
  position: 1,
  title: 'Hafta 1',
  days: [
    { id: 'd2', position: 2, title: 'Gün 2', offset_days: 2 },
    { id: 'd1', position: 1, title: 'Gün 1', offset_days: 1 },
  ],
  pages: [page('c', 3, 'd1'), page('a', 1), page('b', 2, 'd1'), page('x', 1, 'd2')],
};
const mods: ModuleRow[] = [
  { id: 'm', position: 1, code: 'baslangic', title: 'Başlangıç', weeks: [week] },
];

describe('içerik ağacı', () => {
  it('sonraki sıra numarası boşluklara rağmen en büyüğün bir fazlası', () => {
    expect(nextPosition([])).toBe(1);
    expect(nextPosition([{ position: 1 }, { position: 4 }])).toBe(5);
  });
  it('benzersiz modül kodu', () => {
    expect(uniqueCode('Başlangıç', [])).toBe('baslangic');
    expect(uniqueCode('Başlangıç', ['baslangic', 'baslangic_2'])).toBe('baslangic_3');
    expect(uniqueCode('2. Modül', [])).toMatch(/^[a-z][a-z0-9_]{1,63}$/);
    expect(uniqueCode('', [])).toMatch(/^[a-z][a-z0-9_]{1,63}$/);
  });
  it('sayfaları günlere göre gruplar', () => {
    const g = groupPages(week);
    expect(g.free.map((p) => p.id)).toEqual(['a']);
    expect(g.byDay.map((d) => [d.day.id, d.pages.map((p) => p.id)])).toEqual([
      ['d1', ['b', 'c']],
      ['d2', ['x']],
    ]);
  });
  it('sayım ve yayın engelleri', () => {
    expect(countTree(mods)).toEqual({ modules: 1, weeks: 1, pages: 4 });
    const blockers = publishBlockers(
      mods,
      new Map([
        ['a', 1],
        ['b', 2],
        ['c', 1],
      ]),
    );
    expect(blockers).toEqual(['"Başlangıç › Hafta 1 › x" sayfası boş: en az bir blok ekleyin.']);
    expect(publishBlockers([], new Map())).toEqual(['Programda hiç sayfa yok.']);
  });
  it('blok doğrulama', () => {
    expect(blockProblem('text', emptyProps('text'))).toBe('Metin boş.');
    expect(blockProblem('text', { md: 'Merhaba' })).toBeNull();
    expect(blockProblem('assessment', emptyProps('assessment'))).toBe('Ölçek seçin.');
    expect(
      blockProblem('assessment', { instrumentVersionId: '00000000-0000-4000-8000-000000000001' }),
    ).toBeNull();
    expect(blockProblem('exercise', { instrumentVersionId: '', prompt: 'Yaz' })).toBe(
      'Form seçin.',
    );
    expect(blockProblem('exercise', { instrumentVersionId: 'x' })).toMatch(/^instrumentVersionId/);
    expect(
      blockProblem('exercise', { instrumentVersionId: '00000000-0000-4000-8000-000000000001' }),
    ).toBeNull();
  });
});

describe('egzersiz bloğu', () => {
  it('egzersiz seçilmeden eksik sayılır', () => {
    expect(blockProblem('practice', { programVersionId: '' })).toBe('Egzersiz seçin.');
    expect(
      blockProblem('practice', {
        programVersionId: '00000000-0000-4000-8000-000000000001',
        reminder: { mode: 'none' },
      }),
    ).toBeNull();
  });
});
