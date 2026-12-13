import { describe, expect, it } from 'vitest';
import { AnswerError, InstrumentDefinition, Reminder, scoreResponse } from '../src/index.js';

// Veritabanı testindeki (supabase/tests/10_fixtures.sql) örnek ölçeğin AYNISI:
// iki taraf aynı puanı vermeli.
const def = InstrumentDefinition.parse({
  items: [
    {
      id: 'q1',
      text: 'Gergin',
      type: 'single_choice',
      options: [0, 1, 2, 3].map((v) => ({ value: v, label: String(v) })),
    },
    {
      id: 'q2',
      text: 'Huzurlu',
      type: 'single_choice',
      reverse: true,
      options: [0, 1, 2, 3].map((v) => ({ value: v, label: String(v) })),
    },
    {
      id: 'q3',
      text: 'Belirtiler',
      type: 'multi_choice',
      required: false,
      options: [1, 2, 4].map((v) => ({ value: v, label: String(v) })),
    },
    { id: 'q4', text: 'Gün puanı', type: 'number', min: 0, max: 10 },
    { id: 'q5', text: 'Not', type: 'text', required: false },
  ],
  scoring: {
    total: { method: 'sum' },
    subscales: [{ code: 'kaygi', name: 'Kaygı', method: 'mean', items: ['q1', 'q2'] }],
    bands: [
      { scale: 'total', min: 0, max: 9, label: 'Düşük', level: 0 },
      { scale: 'total', min: 10, max: 30, label: 'Yüksek', level: 2 },
      { scale: 'kaygi', min: 2, max: 3, label: 'Belirgin', level: 1 },
    ],
  },
});

describe('ölçek puanlama (veritabanıyla aynı sonuç)', () => {
  it('ters madde, çoklu seçim, alt ölçek ortalaması ve aralıklar', () => {
    expect(scoreResponse(def, { q1: 2, q2: 1, q3: [1, 4], q4: 7, q5: 'iyi' })).toEqual({
      total: 16,
      subscales: { kaygi: 2 },
      bands: { total: { label: 'Yüksek', level: 2 }, kaygi: { label: 'Belirgin', level: 1 } },
      answered: 5,
    });
  });

  it('boş isteğe bağlı soru puanı düşürmez', () => {
    const s = scoreResponse(def, { q1: 0, q2: 3, q4: 2 });
    expect(s.total).toBe(2);
    expect(s.bands.total?.label).toBe('Düşük');
    expect(s.subscales.kaygi).toBe(0);
  });

  it('hatalı yanıtlar reddedilir', () => {
    expect(() => scoreResponse(def, { q1: 2 })).toThrow(AnswerError);
    expect(() => scoreResponse(def, { q1: 9, q2: 1, q4: 1 })).toThrow(/seçenek/);
    expect(() => scoreResponse(def, { q1: 1, q2: 1, q4: 11 })).toThrow(/aralık/);
  });
});

describe('ölçek tanımı doğrulama', () => {
  it('tekrarlı soru kimliği ve olmayan soruya bağlı alt ölçek reddedilir', () => {
    const bad = InstrumentDefinition.safeParse({
      items: [
        { id: 'a', text: 'x', type: 'number', min: 0, max: 1 },
        { id: 'a', text: 'y', type: 'number', min: 0, max: 1 },
      ],
      scoring: { subscales: [{ code: 's', name: 'S', method: 'sum', items: ['z'] }] },
    });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues.map((i) => i.message).join(' ')).toMatch(/iki kez.*olmayan soruya/s);
  });

  it('seçmeli soru en az iki seçenek ister', () => {
    expect(
      InstrumentDefinition.safeParse({
        items: [{ id: 'a', text: 'x', type: 'single_choice', options: [{ value: 1, label: 'x' }] }],
      }).success,
    ).toBe(false);
  });
});

describe('egzersiz formları', () => {
  it('uzun not, 0–10 kaydırıcı ve onay kutusu tanımda geçerli', () => {
    const r = InstrumentDefinition.safeParse({
      instructions: 'Bugünü yaz.',
      items: [
        { id: 'not', text: 'Not', type: 'text', multiline: true },
        { id: 'puan', text: 'Yoğunluk', type: 'number', min: 0, max: 10, display: 'slider' },
        {
          id: 'yaptim',
          text: 'Yaptım',
          type: 'single_choice',
          display: 'checkbox',
          options: [
            { value: 0, label: 'Hayır' },
            { value: 1, label: 'Evet' },
          ],
        },
      ],
    });
    expect(r.success).toBe(true);
  });
  it('hatırlatma kuralları veritabanıyla aynı', () => {
    expect(Reminder.safeParse({ mode: 'daily', time: '20:00' }).success).toBe(true);
    expect(Reminder.safeParse({ mode: 'daily', time: '24:00' }).success).toBe(false);
    expect(Reminder.safeParse({ mode: 'weekdays', time: '09:00', days: [] }).success).toBe(false);
    expect(Reminder.safeParse({ mode: 'weekdays', time: '09:00', days: [1, 3] }).success).toBe(
      true,
    );
    expect(
      Reminder.safeParse({ mode: 'after_session', time: '10:00', afterDays: 15 }).success,
    ).toBe(false);
    expect(Reminder.safeParse({ mode: 'none' }).success).toBe(true);
  });
});
