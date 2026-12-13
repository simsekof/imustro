import { describe, expect, it } from 'vitest';
import {
  asSettings,
  fieldKind,
  move,
  newField,
  reminderText,
  withMode,
} from '../src/lib/exerciseForm';
import {
  countsByFilter,
  filterItems,
  groupByApproach,
  type LibraryItem,
  summaryLine,
} from '../src/lib/library';

const WS = 'ws-a';
const item = (p: Partial<LibraryItem>): LibraryItem => ({
  item_type: 'program',
  id: 'x',
  workspace_id: WS,
  name: 'Ad',
  description: '',
  program_kind: 'course',
  visibility: 'private',
  copied: false,
  published_version_id: 'v',
  published_version: 1,
  draft_version: null,
  modules: 2,
  weeks: 12,
  pages: 48,
  fields: null,
  clients: 0,
  approaches: [],
  ...p,
});

describe('kütüphane süzme', () => {
  const items = [
    item({ id: '1', name: 'Duygu düzenleme programı' }),
    item({ id: '2', name: 'Nefes', program_kind: 'exercise' }),
    item({ id: '3', name: 'Düşünce kaydı', item_type: 'form', program_kind: null, fields: 3 }),
    item({ id: '4', name: 'Kütüphane programı', workspace_id: 'platform' }),
  ];
  it('sekme, tür ve arama birlikte süzer', () => {
    const o = { workspaceId: WS, tab: 'own' as const, query: '' };
    expect(filterItems(items, { ...o, filter: 'all' }).map((i) => i.id)).toEqual(['1', '2', '3']);
    expect(filterItems(items, { ...o, filter: 'form' }).map((i) => i.id)).toEqual(['3']);
    expect(filterItems(items, { ...o, tab: 'library', filter: 'all' }).map((i) => i.id)).toEqual([
      '4',
    ]);
    // Türkçe harf ve aksandan bağımsız arama.
    expect(filterItems(items, { ...o, filter: 'all', query: 'DUSUNCE' }).map((i) => i.id)).toEqual([
      '3',
    ]);
    expect(countsByFilter(items, o)).toEqual({ all: 3, course: 1, exercise: 1, form: 1 });
  });
  it('kart özeti', () => {
    expect(summaryLine(item({ clients: 14 }), true)).toBe(
      '2 modül · 12 hafta · 48 sayfa · 14 danışan bu programda',
    );
    expect(summaryLine(item({ published_version: null }), true)).toContain('henüz yayında değil');
    expect(summaryLine(item({ item_type: 'form', fields: 3, clients: 2 }), true)).toBe(
      '3 alan · 2 danışan dolduruyor',
    );
  });
});

describe('egzersiz formu', () => {
  it('alan türleri tanım ↔ ekran arasında korunur', () => {
    for (const k of ['short', 'long', 'scale', 'choice', 'check'] as const)
      expect(fieldKind(newField([], k))).toBe(k);
  });
  it('sıralama ve hatırlatma', () => {
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    const r = withMode({ mode: 'daily', time: '08:30' }, 'weekdays');
    expect(r).toEqual({ mode: 'weekdays', time: '08:30', days: [1, 3, 5], clientCanChange: true });
    expect(reminderText(r)).toBe("Pzt, Çar, Cum günleri 08:30'de hatırlatılır.");
    expect(asSettings({})).toEqual({
      reminder: { mode: 'none', clientCanChange: true },
      shareWithExpert: true,
    });
  });
});

describe('terapi yaklaşımı', () => {
  const A = [
    { id: 'act', name: 'ACT', position: 2, active: true },
    { id: 'bdt', name: 'BDT', position: 1, active: true },
    { id: 'eski', name: 'Eski', position: 3, active: false },
  ];
  const items = [
    item({ id: '1', workspace_id: 'p', approaches: ['bdt', 'act'] }),
    item({ id: '2', workspace_id: 'p', approaches: ['act'] }),
    item({ id: '3', workspace_id: 'p', approaches: ['eski'] }),
  ];
  it('yaklaşım başlıkları altında gruplar; etiketsiz ve gizli yaklaşımlılar Diğer', () => {
    expect(groupByApproach(items, A).map((g) => [g.name, g.items.map((i) => i.id)])).toEqual([
      ['BDT', ['1']],
      ['ACT', ['1', '2']],
      ['Diğer', ['3']],
    ]);
  });
  it('yaklaşıma göre süzer', () => {
    const o = { workspaceId: WS, tab: 'library' as const, query: '', filter: 'all' as const };
    expect(filterItems(items, { ...o, approach: 'act' }).map((i) => i.id)).toEqual(['1', '2']);
  });
});
