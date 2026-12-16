import { describe, expect, it } from 'vitest';
import { compareAnswers, type InstrumentDefinition } from '../src/index.js';

const def = {
  items: [
    {
      id: 'q1',
      text: 'Uyku',
      type: 'single_choice',
      options: [
        { value: 0, label: 'Hiç' },
        { value: 3, label: 'Çok' },
      ],
    },
    { id: 'q2', text: 'Not', type: 'text' },
  ],
} as unknown as InstrumentDefinition;

describe('yanıt karşılaştırma', () => {
  it('madde kimliğiyle eşleştirir ve değişeni işaretler', () => {
    const rows = compareAnswers(def, { q1: 3, q2: 'iyi' }, { def, answers: { q1: 0, q2: 'iyi' } });
    expect(rows[0]).toMatchObject({ now: 'Çok', before: 'Hiç', changed: true });
    expect(rows[1]).toMatchObject({ now: 'iyi', before: 'iyi', changed: false });
  });
  it('önceki yoksa yalnız bugünkü yanıt', () => {
    expect(compareAnswers(def, { q1: 0 })[1]).toMatchObject({ now: '—', before: undefined });
  });
});
