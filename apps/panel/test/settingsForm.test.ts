import { SETTINGS } from '@imustro/shared';
import { describe, expect, it } from 'vitest';
import { listUnits, parseInput, rowsToInput, toInput, toRows } from '../src/lib/settingsForm';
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
  it('liste satırları: okunur birim, aynı kayıt biçimi', () => {
    const def = SETTINGS['sessions.reminder_offsets_minutes'];
    const rows = toRows(def, [1440, 15, 120, 90]);
    expect(toRows(def, [2880])).toEqual([{ n: '2', mult: 1440 }]);
    expect(rows).toEqual([
      { n: '24', mult: 60 },
      { n: '15', mult: 1 },
      { n: '2', mult: 60 },
      { n: '90', mult: 1 },
    ]);
    expect(parseInput(def, rowsToInput(rows))).toEqual({ ok: true, value: [1440, 15, 120, 90] });
    // tekrar, boş satır, sınır
    expect(
      parseInput(
        def,
        rowsToInput([
          { n: '1', mult: 1440 },
          { n: '24', mult: 60 },
        ]),
      ),
    ).toEqual({
      ok: false,
      error: 'Aynı değer iki kez girilmiş',
    });
    expect(parseInput(def, rowsToInput([{ n: '', mult: 1 }]))).toMatchObject({ ok: false });
    expect(parseInput(def, rowsToInput([{ n: '2', mult: 1 }]))).toMatchObject({
      ok: false,
      error: 'Her değer 5 dakika ile 7 gün arasında olmalı',
    });
    expect(parseInput(def, '')).toEqual({ ok: true, value: [] });
    // süreler: gün birimi yok, en az bir süre
    const d = SETTINGS['sessions.durations'];
    expect(listUnits(d).map((u) => u.label)).toEqual(['dakika', 'saat']);
    expect(parseInput(d, '')).toMatchObject({ ok: false, error: 'En az 1 değer olmalı' });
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
