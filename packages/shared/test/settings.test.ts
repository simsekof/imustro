import { describe, expect, it } from 'vitest';
import {
  checkSettingInvariants,
  resolveAll,
  resolveSetting,
  SETTING_KEYS,
  SETTINGS,
  type SettingRecord,
  settingSchema,
} from '../src/index.js';

const at = new Date('2027-02-01T10:00:00Z');
const g = (
  key: string,
  value: unknown,
  validFrom = '2027-01-01T00:00:00Z',
  validTo?: string,
): SettingRecord => ({
  key,
  scope: 'global',
  scopeId: null,
  value,
  validFrom,
  validTo: validTo ?? null,
});

describe('ayar kayıt defteri', () => {
  it('her varsayılan kendi şemasına uyar', () => {
    for (const key of SETTING_KEYS) {
      expect(settingSchema(SETTINGS[key]).safeParse(SETTINGS[key].default).success, key).toBe(true);
    }
  });

  it('varsayılanlar tutarlılık kurallarını sağlar', () => {
    const d = resolveAll([], { at });
    expect(checkSettingInvariants((k) => d[k])).toEqual([]);
  });

  it('uzman uyarısı danışan hatırlatmasından önce olamaz', () => {
    const d = resolveAll([g('reminders.expert_alert_day', 3)], { at });
    expect(checkSettingInvariants((k) => d[k])).toHaveLength(1);
  });
});

describe('ayar çözümleyici', () => {
  it('kayıt yoksa varsayılan', () => {
    expect(resolveSetting('reminders.client_nudge_day', [], { at })).toEqual({
      value: 3,
      source: 'default',
    });
  });

  it('dar kapsam genişi ezer: proje > program > track > genel', () => {
    const recs: SettingRecord[] = [
      g('reminders.client_nudge_day', 5),
      { ...g('reminders.client_nudge_day', 4), scope: 'track', scopeId: 't1' },
      { ...g('reminders.client_nudge_day', 6), scope: 'program', scopeId: 'p1' },
      { ...g('reminders.client_nudge_day', 2), scope: 'project', scopeId: 'pr1' },
    ];
    const ctx = { at, trackId: 't1', programId: 'p1', projectId: 'pr1' };
    expect(resolveSetting('reminders.client_nudge_day', recs, ctx)).toEqual({
      value: 2,
      source: 'project',
    });
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { ...ctx, projectId: null }).source,
    ).toBe('program');
    expect(resolveSetting('reminders.client_nudge_day', recs, { at, trackId: 't1' }).source).toBe(
      'track',
    );
    expect(resolveSetting('reminders.client_nudge_day', recs, { at, trackId: 'baska' }).value).toBe(
      5,
    );
  });

  it('başka bir projenin kaydı uygulanmaz', () => {
    const recs = [
      { ...g('reminders.client_nudge_day', 2), scope: 'project' as const, scopeId: 'pr1' },
    ];
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { at, projectId: 'pr2' }).source,
    ).toBe('default');
  });

  it('izin verilmeyen kapsamdaki kayıt yok sayılır', () => {
    const recs = [
      { ...g('sessions.expert_buffer_minutes', 30), scope: 'project' as const, scopeId: 'pr1' },
    ];
    expect(
      resolveSetting('sessions.expert_buffer_minutes', recs, { at, projectId: 'pr1' }).value,
    ).toBe(10);
  });

  it('geçerlilik tarihleri: gelecekteki ve süresi bitmiş kayıtlar uygulanmaz, en yeni kazanır', () => {
    const recs = [
      g('reminders.client_nudge_day', 7, '2026-01-01T00:00:00Z', '2027-01-15T00:00:00Z'),
      g('reminders.client_nudge_day', 4, '2027-01-15T00:00:00Z'),
      g('reminders.client_nudge_day', 2, '2027-01-20T00:00:00Z'),
      g('reminders.client_nudge_day', 9, '2027-03-01T00:00:00Z'),
    ];
    expect(resolveSetting('reminders.client_nudge_day', recs, { at }).value).toBe(2);
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { at: new Date('2027-01-10T00:00:00Z') })
        .value,
    ).toBe(7);
  });

  it('şemaya uymayan değer atlanır ve bir üst kapsama düşülür', () => {
    const recs = [
      g('reminders.client_nudge_day', 5),
      { ...g('reminders.client_nudge_day', 999), scope: 'project' as const, scopeId: 'pr1' },
    ];
    expect(resolveSetting('reminders.client_nudge_day', recs, { at, projectId: 'pr1' })).toEqual({
      value: 5,
      source: 'global',
    });
  });
});
