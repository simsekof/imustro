import type { InstrumentDefinition } from '@imustro/shared';
import { describe, expect, it } from 'vitest';
import { entrySummary, isTaskDue, missingRequired, relativeDay, toPayload } from '../src/lib/forms';

const def: InstrumentDefinition = {
  instructions: 'Yaz',
  items: [
    { id: 'durum', text: 'Durum', type: 'text', multiline: true },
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
    { id: 'not', text: 'Not', type: 'text', required: false },
  ],
};

describe('form doldurma', () => {
  it('eksik zorunlu alanlar (onay kutusu hariç)', () => {
    expect(missingRequired(def, { durum: '   ' })).toEqual(['durum', 'puan']);
    expect(missingRequired(def, { durum: 'x', puan: 0 })).toEqual([]);
  });
  it('gönderilecek yanıt', () => {
    expect(toPayload(def, { durum: ' Gerildim ', puan: 6, not: '' })).toEqual({
      durum: 'Gerildim',
      puan: 6,
      yaptim: 0,
    });
  });
  it('özet ve tarih', () => {
    expect(entrySummary(def, { durum: 'Toplantı', puan: 3 })).toBe('Toplantı');
    expect(entrySummary(def, { puan: 3 })).toBe('Yoğunluk: 3');
    const now = new Date('2026-12-13T18:00:00');
    expect(relativeDay('2026-12-13T08:00:00', now)).toBe('bugün');
    expect(relativeDay('2026-12-12T23:00:00', now)).toBe('dün');
  });
});

describe('ölçeğin sırası', () => {
  it('egzersiz hep açık, ölçek günü gelince açık', () => {
    expect(isTaskDue({ purpose: 'exercise', nextDue: '2099-01-01' }, '2026-12-17')).toBe(true);
    expect(isTaskDue({ purpose: 'assessment', nextDue: '2026-12-18' }, '2026-12-17')).toBe(false);
    expect(isTaskDue({ purpose: 'assessment', nextDue: '2026-12-17' }, '2026-12-17')).toBe(true);
  });
});
