import { describe, expect, it } from 'vitest';
import { buildWeekItems, opensIn, type PageRow } from '../src/lib/week';

const page = (id: string, over: Partial<PageRow> = {}): PageRow => ({
  id,
  title: id,
  position: 1,
  required: true,
  hidden_by_default: false,
  day: null,
  blocks: [],
  ...over,
});

describe('bu hafta', () => {
  it('gizli sayfa yalnız kuralla açıldıysa görünür', () => {
    const pages = [page('a'), page('gizli', { hidden_by_default: true })];
    expect(buildWeekItems(pages).map((i) => i.pageId)).toEqual(['a']);
    expect(buildWeekItems(pages, new Set(['gizli'])).map((i) => i.pageId)).toEqual(['a', 'gizli']);
  });

  it('gün ve sayfa sırasına göre dizer, tür ve süre çıkarır', () => {
    const items = buildWeekItems([
      page('ek', { position: 9 }),
      page('g2', {
        day: { position: 2, offset_days: 1 },
        blocks: [{ type: 'audio', position: 1, props: { durationSec: 360 } }],
      }),
      page('g1', {
        day: { position: 1, offset_days: 0 },
        blocks: [{ type: 'text', position: 1, props: {} }],
      }),
    ]);
    expect(items.map((i) => i.pageId)).toEqual(['g1', 'g2', 'ek']);
    expect(items[1]).toMatchObject({ kind: 'audio', minutes: 6, dayLabel: '2. gün' });
    expect(items[0]).toMatchObject({ kind: 'reading', minutes: null });
  });

  it('günler açılış gününe göre sırayla açılır, çıkarılan sayfa görünmez', () => {
    const opened = new Date('2026-12-14T10:00:00');
    const now = new Date('2026-12-15T09:00:00');
    expect(opensIn({ position: 1, offset_days: 0 }, opened, now)).toBe(0);
    expect(opensIn({ position: 3, offset_days: null }, opened, now)).toBe(1);
    expect(opensIn(null, opened, now)).toBe(0);
    const items = buildWeekItems([page('a'), page('b')], new Set(), { skipped: new Set(['b']) });
    expect(items.map((i) => i.pageId)).toEqual(['a']);
  });
});
