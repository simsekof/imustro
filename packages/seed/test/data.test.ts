import { Block, InstrumentDefinition, parseRule } from '@imustro/shared';
import { describe, expect, it } from 'vitest';
import { buildSeed, seedId, TEST_EMAIL_DOMAIN } from '../src/data.js';

describe('test verisi', () => {
  const s = buildSeed();

  it('tüm e-postalar test alan adında', () => {
    expect(s.users.every((u) => u.email.endsWith(`@${TEST_EMAIL_DOMAIN}`))).toBe(true);
  });

  it('kimlikler benzersiz ve deterministik', () => {
    const ids = [
      s.users,
      s.workspaces,
      s.modules,
      s.weeks,
      s.days,
      s.pages,
      s.blocks,
      s.instruments,
      s.instrumentVersions,
      s.assignments,
      s.responses,
      s.invites,
    ]
      .flat()
      .map((x) => x.id);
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

  it('her kullanıcı en az bir çalışma alanına üye; platform yöneticisi tek', () => {
    expect(s.users.every((u) => u.memberships.length > 0)).toBe(true);
    expect(s.users.filter((u) => u.platformAdmin)).toHaveLength(1);
    expect(new Set(s.workspaces.map((w) => w.kind))).toEqual(
      new Set(['platform', 'clinic', 'solo']),
    );
  });

  it('kayıtlı danışanlar ve uzmanları aynı çalışma alanında', () => {
    const member = (ws: string, user: string, role: string) =>
      s.memberships.some((m) => m.workspace_id === ws && m.user_id === user && m.role === role);
    for (const e of s.enrollments) {
      expect(member(e.workspace_id, e.client_id, 'client')).toBe(true);
      expect(member(e.workspace_id, e.expert_id, 'expert')).toBe(true);
    }
  });

  it('ölçek tanımları geçerli, örnek ölçümler gelişim gösterir', () => {
    for (const v of s.instrumentVersions)
      expect(InstrumentDefinition.safeParse(v.definition).success).toBe(true);
    const totals = s.responses.map((r) => r.scores.total ?? 0);
    expect(totals).toHaveLength(3);
    expect(totals[0]).toBeGreaterThan(totals[2] ?? 0);
  });

  it('seedId aralık kontrolü', () => {
    expect(() => seedId(300, 1)).toThrow();
  });
});
