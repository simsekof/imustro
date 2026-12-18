import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AI_MODELS,
  checkSettingInvariants,
  EXPERT_EDITABLE_KEYS,
  EXPERT_OWNED_KEYS,
  expertLock,
  moodOptions,
  resolveAll,
  resolveSetting,
  SETTING_KEYS,
  SETTINGS,
  type SettingRecord,
  settingSchema,
} from '../src/index.js';

const at = new Date('2027-02-01T10:00:00Z');
const W = 'w1';
/** Çalışma alanına ait kayıt. */
const s = (
  key: string,
  value: unknown,
  scope: SettingRecord['scope'],
  scopeId: string | null = null,
): SettingRecord => ({ ...g(key, value), scope, workspaceId: W, scopeId });
const g = (
  key: string,
  value: unknown,
  validFrom = '2027-01-01T00:00:00Z',
  validTo?: string,
): SettingRecord => ({
  key,
  scope: 'global',
  workspaceId: null,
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

  it('dar kapsam genişi ezer: uzman > proje > program > track > klinik > genel', () => {
    const recs: SettingRecord[] = [
      g('reminders.client_nudge_day', 5),
      s('reminders.client_nudge_day', 7, 'workspace'),
      s('reminders.client_nudge_day', 4, 'track', 't1'),
      s('reminders.client_nudge_day', 6, 'program', 'p1'),
      s('reminders.client_nudge_day', 2, 'project', 'pr1'),
    ];
    const ctx = { at, workspaceId: W, trackId: 't1', programId: 'p1', projectId: 'pr1' };
    expect(resolveSetting('reminders.client_nudge_day', recs, ctx)).toEqual({
      value: 2,
      source: 'project',
    });
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { ...ctx, projectId: null }).source,
    ).toBe('program');
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { at, workspaceId: W, trackId: 't1' })
        .source,
    ).toBe('track');
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { at, workspaceId: W, trackId: 'baska' })
        .value,
    ).toBe(7);
    expect(resolveSetting('reminders.client_nudge_day', recs, { at }).value).toBe(5);
  });

  it('uzman tercihi kliniğin varsayılanını ezer', () => {
    const recs: SettingRecord[] = [
      s('sessions.offers_intake', false, 'workspace'),
      s('sessions.offers_intake', true, 'expert', 'e1'),
    ];
    const ctx = { at, workspaceId: W };
    expect(resolveSetting('sessions.offers_intake', recs, { ...ctx, expertId: 'e1' }).value).toBe(
      true,
    );
    expect(resolveSetting('sessions.offers_intake', recs, { ...ctx, expertId: 'e2' }).value).toBe(
      false,
    );
  });

  it('başka bir çalışma alanının ya da projenin kaydı uygulanmaz', () => {
    const recs = [
      s('reminders.client_nudge_day', 2, 'project', 'pr1'),
      s('reminders.client_nudge_day', 9, 'workspace'),
    ];
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { at, workspaceId: W, projectId: 'pr2' })
        .value,
    ).toBe(9);
    expect(
      resolveSetting('reminders.client_nudge_day', recs, {
        at,
        workspaceId: 'w2',
        projectId: 'pr1',
      }).source,
    ).toBe('default');
  });

  it('izin verilmeyen kapsamdaki kayıt yok sayılır', () => {
    const recs = [s('sessions.expert_buffer_minutes', 30, 'project', 'pr1')];
    expect(
      resolveSetting('sessions.expert_buffer_minutes', recs, {
        at,
        workspaceId: W,
        projectId: 'pr1',
      }).value,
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
      s('reminders.client_nudge_day', 999, 'project', 'pr1'),
    ];
    expect(
      resolveSetting('reminders.client_nudge_day', recs, { at, workspaceId: W, projectId: 'pr1' }),
    ).toEqual({
      value: 5,
      source: 'global',
    });
  });
});

describe('yapay zekâ ayarları veritabanıyla uyumlu', () => {
  // Veritabanı (begin_ai_import) ayar satırı yokken kendi varsayılanını kullanır;
  // o değerler kayıt defteriyle aynı kalmalı.
  const sql = readFileSync(
    fileURLToPath(
      new URL('../../../supabase/migrations/20261213001100_ai_import.sql', import.meta.url),
    ),
    'utf8',
  );
  const sqlDefault = (key: string): string | undefined =>
    new RegExp(`global_setting\\('${key.replace('.', '\\.')}', '([^']+)'\\)`).exec(sql)?.[1];

  it('varsayılanlar aynı', () => {
    expect(JSON.parse(sqlDefault('ai.import_monthly_limit') ?? 'null')).toBe(
      SETTINGS['ai.import_monthly_limit'].default,
    );
    expect(JSON.parse(sqlDefault('ai.import_max_chars') ?? 'null')).toBe(
      SETTINGS['ai.import_max_chars'].default,
    );
    expect(JSON.parse(sqlDefault('ai.import_model') ?? 'null')).toBe(
      SETTINGS['ai.import_model'].default,
    );
  });

  it('model listesi aynı', () => {
    const list = /v_model not in \(([^)]+)\)/.exec(sql)?.[1] ?? '';
    expect(list.split(',').map((x) => x.trim().replaceAll("'", ''))).toEqual([...AI_MODELS]);
  });

  it('yalnız genel kapsamda', () => {
    for (const k of SETTING_KEYS.filter((k) => k.startsWith('ai.'))) {
      expect(SETTINGS[k].scopes).toEqual(['global']);
    }
  });
});

describe('medya ayarları veritabanıyla uyumlu', () => {
  const sql = readFileSync(
    fileURLToPath(
      new URL(
        '../../../supabase/migrations/20261214000100_program_builder_media.sql',
        import.meta.url,
      ),
    ),
    'utf8',
  );
  it('varsayılanlar aynı', () => {
    const m = /when 'image' then '(\d+)' when 'video' then '(\d+)' else '(\d+)'/.exec(sql);
    expect(Number(m?.[1])).toBe(SETTINGS['media.max_image_mb'].default);
    expect(Number(m?.[2])).toBe(SETTINGS['media.max_video_mb'].default);
    expect(Number(m?.[3])).toBe(SETTINGS['media.max_audio_mb'].default);
    const q = /global_setting\('media\.workspace_quota_mb', '(\d+)'\)/.exec(sql);
    expect(Number(q?.[1])).toBe(SETTINGS['media.workspace_quota_mb'].default);
  });
});

describe('duygular', () => {
  it('ayardaki listeyi kataloğa göre süzer, tekrarı atar', () => {
    expect(moodOptions(['sad', 'yok', 'sad', 'happy']).map((m) => m.key)).toEqual(['sad', 'happy']);
  });
  it('duygu listesi ayarı en az 2, tekrar yok', () => {
    const sch = settingSchema(SETTINGS['client_app.moods']);
    expect(sch.safeParse(['happy']).success).toBe(false);
    expect(sch.safeParse(['happy', 'happy']).success).toBe(false);
    expect(sch.safeParse(['happy', 'sad', 'calm']).success).toBe(true);
  });
});

describe('uzmanın kendi ayarları ve kurum kilidi', () => {
  const ctx = { at, workspaceId: W, expertId: 'e1' };
  const ws = (key: string, value: unknown) => s(key, value, 'workspace');
  const ex = (key: string, value: unknown) => s(key, value, 'expert', 'e1');
  const glob = (key: string, value: unknown): SettingRecord => ({
    ...g(key, value),
    scope: 'global',
  });

  it('izinli ayarda uzmanın değeri geçerli', () => {
    const r = [ws('sessions.expert_buffer_minutes', 5), ex('sessions.expert_buffer_minutes', 25)];
    expect(resolveSetting('sessions.expert_buffer_minutes', r, ctx)).toEqual({
      value: 25,
      source: 'expert',
    });
    expect(
      resolveSetting('sessions.expert_buffer_minutes', r, { ...ctx, expertId: 'e2' }).value,
    ).toBe(5);
  });

  it('klinik kilitleyince uzmanın değeri yok sayılır, kilit açılınca döner', () => {
    const r = [
      ws('sessions.expert_buffer_minutes', 5),
      ex('sessions.expert_buffer_minutes', 25),
      ws('team.expert_locked', ['sessions.expert_buffer_minutes']),
    ];
    expect(resolveSetting('sessions.expert_buffer_minutes', r, ctx).value).toBe(5);
    const open = [...r, { ...ws('team.expert_locked', []), validFrom: '2027-01-15T00:00:00Z' }];
    expect(resolveSetting('sessions.expert_buffer_minutes', open, ctx).value).toBe(25);
  });

  it('platform kilidini klinik açamaz', () => {
    const r = [
      ex('sessions.durations', [25, 45]),
      glob('team.expert_locked', ['sessions.durations']),
      ws('team.expert_locked', []),
    ];
    expect(resolveSetting('sessions.durations', r, ctx).value).toEqual([20, 30, 50]);
    expect(expertLock('sessions.durations', r, ctx)).toEqual({ platform: true, clinic: false });
  });

  it('izinsiz anahtardaki uzman kaydı sayılmaz', () => {
    const r = [ex('sessions.video_enabled', false), ex('sessions.client_change_min_hours', 9)];
    expect(resolveSetting('sessions.video_enabled', r, ctx).value).toBe(true);
    expect(resolveSetting('sessions.client_change_min_hours', r, ctx).value).toBe(0);
  });

  it('hatırlatma varsayılanları uzmana özel olabilir', () => {
    const r = [ws('reminders.form_time', '18:00'), ex('reminders.form_time', '19:30')];
    expect(resolveSetting('reminders.form_time', r, ctx).value).toBe('19:30');
  });

  it('kayıt defteri tutarlı: uzman kapsamı yalnız izinli anahtarlarda', () => {
    const allowed = new Set<string>([...EXPERT_EDITABLE_KEYS, ...EXPERT_OWNED_KEYS]);
    for (const k of SETTING_KEYS)
      expect((SETTINGS[k].scopes as readonly string[]).includes('expert'), k).toBe(allowed.has(k));
  });

  it('sunucudaki izinli liste ve kurallar kayıt defteriyle aynı', () => {
    const sql = readFileSync(
      fileURLToPath(
        new URL('../../../supabase/migrations/20261218000300_expert_settings.sql', import.meta.url),
      ),
      'utf8',
    );
    const json = /select \('(\{[\s\S]*?\})'::jsonb\) -> p_key/.exec(sql)?.[1] ?? '{}';
    const rules = JSON.parse(json) as Record<string, Record<string, unknown>>;
    expect(Object.keys(rules)).toEqual([...EXPERT_EDITABLE_KEYS]);
    for (const k of EXPERT_EDITABLE_KEYS) {
      const d = SETTINGS[k] as unknown as Record<string, unknown>;
      const r = rules[k] ?? {};
      expect(r.type, k).toBe(d.type);
      if (d.type === 'int' || d.type === 'int_list') {
        expect([r.min, r.max], k).toEqual([d.min, d.max]);
      }
      if (d.type === 'int_list')
        expect([r.minItems, r.maxItems], k).toEqual([d.minItems ?? 0, d.maxItems]);
      if (d.type === 'enum') expect(r.options, k).toEqual(d.options);
    }
  });
});
