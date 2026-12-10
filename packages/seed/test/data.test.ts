import { Block, parseRule } from '@imustro/shared';
import { describe, expect, it } from 'vitest';
import { buildSeed, seedId, TEST_EMAIL_DOMAIN } from '../src/data.js';

describe('test verisi', () => {
  const s = buildSeed();

  it('tüm e-postalar test alan adında', () => {
    expect(s.users.every((u) => u.email.endsWith(`@${TEST_EMAIL_DOMAIN}`))).toBe(true);
  });

  it('kimlikler benzersiz ve deterministik', () => {
    const ids = [s.users, s.modules, s.weeks, s.days, s.pages, s.blocks].flat().map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(buildSeed().blocks.map((b) => b.id)).toEqual(s.blocks.map((b) => b.id));
  });

  it('6 + 6 hafta, sıralar modül içinde 1..n', () => {
    expect(s.weeks).toHaveLength(12);
    for (const m of s.modules) {
      expect(s.weeks.filter((w) => w.module_id === m.id).map((w) => w.position)).toEqual([
        1, 2, 3, 4, 5, 6,
      ]);
    }
  });

  it('bloklar ve kurallar ortak şemalara uyar', () => {
    for (const b of s.blocks)
      expect(Block.safeParse({ type: b.type, props: b.props }).success).toBe(true);
    for (const r of s.rules) {
      expect(() =>
        parseRule({
          id: r.id,
          name: r.name,
          enabled: r.enabled,
          priority: r.priority,
          trigger: { event: r.trigger_event, ref: r.trigger_ref ?? undefined },
          when: r.condition,
          actions: r.actions,
        }),
      ).not.toThrow();
    }
  });

  it('seedId aralık kontrolü', () => {
    expect(() => seedId(300, 1)).toThrow();
  });
});
