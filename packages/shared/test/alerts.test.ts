import { describe, expect, it } from 'vitest';
import {
  checkAlerts,
  InstrumentDefinition,
  scaleRange,
  scoreResponse,
  validateAlertRules,
} from '../src/index.js';

const opts = [0, 1, 2, 3].map((v) => ({ value: v, label: String(v) }));
const def = InstrumentDefinition.parse({
  items: [
    { id: 'a', text: 'A', type: 'single_choice', options: opts },
    { id: 'b', text: 'B', type: 'single_choice', options: opts },
    { id: 'c', text: 'C', type: 'single_choice', options: opts, required: false },
    { id: 'n', text: 'Not', type: 'text', required: false },
  ],
  scoring: { subscales: [{ code: 'iyi', name: 'İyi oluş', method: 'sum', items: ['a', 'b'] }] },
});

describe('ölçeğe özel uyarı puanı', () => {
  it('olası puan aralığı', () => {
    expect(scaleRange(def, 'total')).toEqual({ min: 0, max: 9 });
    expect(scaleRange(def, 'iyi')).toEqual({ min: 0, max: 6 });
  });
  it('ve üstü: sınırda, altında, üstünde', () => {
    const rules = { total: { op: 'gte' as const, value: 5 } };
    const at = (a: number, b: number) => checkAlerts(rules, scoreResponse(def, { a, b }));
    expect(at(2, 3)).toHaveLength(1); // 5: sınırda uyarır
    expect(at(2, 2)).toHaveLength(0); // 4
    expect(at(3, 3)[0]).toEqual({ scale: 'total', score: 6, op: 'gte', value: 5 });
  });
  it('ve altı (düşük puan riskli) ve alt ölçek', () => {
    const rules = { iyi: { op: 'lte' as const, value: 1 } };
    expect(checkAlerts(rules, scoreResponse(def, { a: 1, b: 0 }))).toHaveLength(1);
    expect(checkAlerts(rules, scoreResponse(def, { a: 1, b: 1 }))).toHaveLength(0);
  });
  it('boş kural uyarı vermez', () => {
    expect(checkAlerts({}, scoreResponse(def, { a: 3, b: 3 }))).toEqual([]);
  });
  it('aralık dışı ve bilinmeyen ölçek reddedilir', () => {
    expect(validateAlertRules(def, { total: { op: 'gte', value: 10 } })).toEqual([
      'Toplam puan: uyarı puanı 0 ile 9 arasında olmalı',
    ]);
    expect(validateAlertRules(def, { yok: { op: 'gte', value: 1 } })).toHaveLength(1);
    expect(validateAlertRules(def, { total: { op: 'lte', value: 0 } })).toEqual([]);
  });
});
