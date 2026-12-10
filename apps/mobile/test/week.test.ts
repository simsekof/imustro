import { describe, expect, it } from 'vitest';
import { buildWeekItems, type PageRow } from '../src/lib/week';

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
});
