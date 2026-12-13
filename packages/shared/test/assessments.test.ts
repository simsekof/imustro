import { describe, expect, it } from 'vitest';
import {
  AssessmentDefinition,
  resolveSetting,
  type SettingRecord,
  scoreAssessment,
  scoreChange,
  validateAnswers,
} from '../src/index.js';

// Veritabanı testindeki (supabase/tests/10_fixtures.sql) örnek ölçeğin aynısı.
const def = AssessmentDefinition.parse({
  items: [
    {
      id: 'q1',
      type: 'choice',
      text: 'Soru 1',
      options: [0, 1, 2, 3].map((value) => ({ value, label: String(value) })),
    },
    {
      id: 'q2',
      type: 'choice',
      text: 'Soru 2 (ters)',
      reverse: true,
      options: [0, 1, 2, 3].map((value) => ({ value, label: String(value) })),
    },
    { id: 'q3', type: 'number', text: '0-10', min: 0, max: 10 },
    { id: 'not', type: 'text', text: 'Not' },
  ],
  scales: [
    {
      code: 'toplam',
      label: 'Toplam',
      method: 'sum',
      items: ['q1', 'q2', 'q3'],
      bands: [
        { min: 0, max: 5, label: 'Düşük' },
        { min: 6, max: 16, label: 'Yüksek', flag: true },
      ],
    },
    { code: 'ort', label: 'Ortalama', method: 'mean', items: ['q1', 'q2'] },
  ],
});

describe('ölçek tanımı', () => {
  it('tekrar eden soru kimliğini reddeder', () => {
    const r = AssessmentDefinition.safeParse({
      items: [
        { id: 'q1', type: 'text', text: 'a' },
        { id: 'q1', type: 'text', text: 'b' },
      ],
    });
    expect(r.success).toBe(false);
  });
  it('açık uçlu soruyu puanlamaya almaz', () => {
    const r = AssessmentDefinition.safeParse({
      items: [{ id: 'q1', type: 'text', text: 'a' }],
      scales: [{ code: 't', label: 'T', method: 'sum', items: ['q1'] }],
    });
    expect(r.success).toBe(false);
  });
  it('çakışan puan aralıklarını reddeder', () => {
    const r = AssessmentDefinition.safeParse({
      items: [{ id: 'q1', type: 'number', text: 'a', min: 0, max: 5 }],
      scales: [
        {
          code: 't',
          label: 'T',
          method: 'sum',
          items: ['q1'],
          bands: [
            { min: 0, max: 3, label: 'a' },
            { min: 3, max: 5, label: 'b' },
          ],
        },
      ],
    });
    expect(r.success).toBe(false);
  });
});

describe('yanıt doğrulama', () => {
  it('zorunlu soruyu, seçenek dışı değeri ve bilinmeyen alanı yakalar', () => {
    expect(validateAnswers(def, { q1: 2, q2: 1 })).toContain('Yanıtlanmamış soru: q3');
    expect(validateAnswers(def, { q1: 7, q2: 1, q3: 4 })).toContain('Geçersiz seçenek: q1');
    expect(validateAnswers(def, { q1: 2, q2: 1, q3: 11 })).toContain('Sayı aralık dışında: q3');
    expect(validateAnswers(def, { q1: 2, q2: 1, q3: 4, puan: 0 })).toContain(
      'Ölçekte olmayan soru: puan',
    );
  });
  it('açık uçlu soru varsayılan olarak isteğe bağlıdır', () => {
    expect(validateAnswers(def, { q1: 2, q2: 1, q3: 4 })).toEqual([]);
  });
});

describe('puanlama (veritabanıyla aynı sonuç)', () => {
  it('ters maddeyi çevirir, aralığı ve uyarıyı bulur', () => {
    const s = scoreAssessment(def, { q1: 2, q2: 1, q3: 4, not: 'iyiyim' });
    expect(s.toplam).toEqual({ score: 8, answered: 3, band: 'Yüksek', flag: true });
    expect(s.ort).toEqual({ score: 2, answered: 2, band: null, flag: false });
  });
  it('boş isteğe bağlı soru ortalamaya girmez', () => {
    const d = AssessmentDefinition.parse({
      items: [
        {
          id: 'a',
          type: 'choice',
          text: 'x',
          reverse: true,
          options: [
            { value: 1, label: '1' },
            { value: 5, label: '5' },
          ],
        },
        { id: 'b', type: 'number', text: 'y', min: 0, max: 9, required: false },
      ],
      scales: [{ code: 's', label: 'S', method: 'mean', items: ['a', 'b'] }],
    });
    expect(scoreAssessment(d, { a: 5 }).s).toEqual({
      score: 1,
      answered: 1,
      band: null,
      flag: false,
    });
  });
  it('gelişim değişimini hesaplar', () => {
    expect(scoreChange([{ score: 14 }, { score: null }, { score: 9 }])).toBe(-5);
    expect(scoreChange([{ score: 14 }])).toBeNull();
  });
});

describe('klinik ve uzman ayarları', () => {
  const rec = (scope: SettingRecord['scope'], scopeId: string | null, value: unknown) => ({
    key: 'reminders.client_nudge_day',
    scope,
    scopeId,
    value,
    validFrom: '2027-01-01T00:00:00Z',
  });
  const records: SettingRecord[] = [
    rec('global', null, 3),
    rec('track', 't1', 4),
    rec('workspace', 'w1', 5),
    rec('expert', 'e1', 6),
  ];
  const at = new Date('2027-02-01T00:00:00Z');
  it('uzman > klinik > seans türü > genel', () => {
    const ctx = { at, trackId: 't1', workspaceId: 'w1', expertId: 'e1' };
    expect(resolveSetting('reminders.client_nudge_day', records, ctx)).toEqual({
      value: 6,
      source: 'expert',
    });
    expect(
      resolveSetting('reminders.client_nudge_day', records, { ...ctx, expertId: 'baska' }),
    ).toEqual({ value: 5, source: 'workspace' });
    expect(
      resolveSetting('reminders.client_nudge_day', records, {
        at,
        trackId: 't1',
        workspaceId: 'w2',
      }),
    ).toEqual({ value: 4, source: 'track' });
  });
});
