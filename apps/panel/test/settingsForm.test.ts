import { SETTINGS } from '@imustro/shared';
import { describe, expect, it } from 'vitest';
import { parseInput, toInput } from '../src/lib/settingsForm';
import { navFor } from '../src/nav';

describe('ayar formu', () => {
  it('tam sayı sınırları', () => {
    const def = SETTINGS['reminders.client_nudge_day'];
    expect(parseInput(def, ' 5 ')).toEqual({ ok: true, value: 5 });
    expect(parseInput(def, '0')).toMatchObject({ ok: false });
    expect(parseInput(def, '2,5')).toMatchObject({ ok: false });
  });
  it('liste', () => {
    const def = SETTINGS['sessions.reminder_offsets_minutes'];
    expect(toInput(def, [1440, 15])).toBe('1440, 15');
    expect(parseInput(def, '1440, 60 15')).toEqual({ ok: true, value: [1440, 60, 15] });
    expect(parseInput(def, '1, 2')).toMatchObject({ ok: false });
  });
  it('seçenek', () => {
    const def = SETTINGS['payments.payout_cycle'];
    expect(parseInput(def, 'weekly')).toEqual({ ok: true, value: 'weekly' });
    expect(parseInput(def, 'daily')).toMatchObject({ ok: false });
  });
});

describe('menü', () => {
  it('uzman ayarları görmez, yönetici görür', () => {
    expect(navFor(['expert']).some((n) => n.path === '/ayarlar')).toBe(false);
    expect(navFor(['admin']).some((n) => n.path === '/ayarlar')).toBe(true);
    expect(navFor(['client'])).toEqual([]);
  });
});
