import { describe, expect, it } from 'vitest';
import {
  Block,
  effectiveReminder,
  inQuietHours,
  SETTINGS,
  type SettingKey,
  settingSchema,
  typeDefaultReminder,
} from '../src/index.js';

const defaults = (k: SettingKey) => SETTINGS[k].default as never;

describe('katmanlı hatırlatma', () => {
  it('türün varsayılanı ayarlardan gelir', () => {
    expect(typeDefaultReminder('exercise', defaults)).toEqual({ mode: 'daily', time: '20:00' });
    expect(typeDefaultReminder('form', defaults)).toEqual({
      mode: 'after_session',
      time: '18:00',
      afterDays: 2,
    });
  });
  it('programa özel > içeriğin kendi ayarı > varsayılan', () => {
    const typeDefault = typeDefaultReminder('form', defaults);
    const own = { mode: 'daily' as const, time: '21:00' };
    expect(effectiveReminder({ typeDefault }).source).toBe('default');
    expect(effectiveReminder({ own, typeDefault }).reminder).toEqual(own);
    expect(effectiveReminder({ program: { mode: 'none' }, own, typeDefault })).toEqual({
      reminder: { mode: 'none' },
      source: 'program',
    });
  });
  it('sessiz saatler gece yarısını aşabilir', () => {
    expect(inQuietHours('23:30', '22:00', '08:00')).toBe(true);
    expect(inQuietHours('07:59', '22:00', '08:00')).toBe(true);
    expect(inQuietHours('08:00', '22:00', '08:00')).toBe(false);
    expect(inQuietHours('13:00', '12:00', '14:00')).toBe(true);
  });
  it('saat ayarı biçimi denetlenir', () => {
    const s = settingSchema(SETTINGS['notifications.quiet_start']);
    expect(s.safeParse('22:00').success).toBe(true);
    expect(s.safeParse('24:00').success).toBe(false);
  });
  it('egzersiz bloğu ve programa özel hatırlatma', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(
      Block.safeParse({
        type: 'practice',
        props: { programVersionId: id, reminder: { mode: 'daily', time: '21:00' } },
      }).success,
    ).toBe(true);
    expect(
      Block.safeParse({
        type: 'exercise',
        props: { instrumentVersionId: id, reminder: { mode: 'daily', time: '25:00' } },
      }).success,
    ).toBe(false);
  });
});
