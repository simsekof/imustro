import { describe, expect, it } from 'vitest';
import {
  compareAnswers,
  type InstrumentDefinition,
  scoreResponse,
  scoreSummary,
} from '../src/index.js';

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

describe('madde puanı ve sonuç kutusu', () => {
  const opts = [1, 2, 3, 4, 5].map((v) => ({ value: v, label: `s${v}` }));
  const def = {
    items: [1, 2, 3, 4, 5].map((n) => ({
      id: `q${n}`,
      type: 'single_choice' as const,
      text: `Madde ${n}`,
      options: opts,
      ...(n === 3 ? { reverse: true } : {}),
    })),
    scoring: { bands: [{ min: 13, max: 18, label: 'Orta' }] },
  } as unknown as InstrumentDefinition;
  const answers = { q1: 1, q2: 3, q3: 1, q4: 3, q5: 3 };
  it('ters maddede çevrilmiş puan, toplam 15/25 ve önceki ile fark', () => {
    const rows = compareAnswers(def, answers, { def, answers: { ...answers, q1: 3 } });
    expect(rows[2]).toMatchObject({ reverse: true, nowPoints: 5, now: 's1' });
    expect(rows[0]).toMatchObject({ nowPoints: 1, beforePoints: 3 });
    const s = scoreResponse(def, answers);
    expect(s.total).toBe(15);
    const [total] = scoreSummary(def, s, { total: 17, subscales: {} });
    expect(total).toMatchObject({ value: 15, min: 5, max: 25, band: 'Orta', before: 17, diff: -2 });
  });
});
