import { describe, expect, it } from 'vitest';
import { evaluateCondition, parseRule, type Rule, runRules } from '../src/index.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const highScore: Rule = parseRule({
  id: id(1),
  name: 'Yüksek başlangıç puanı',
  enabled: true,
  priority: 10,
  trigger: { event: 'assessment_completed', ref: 'baslangic_olcegi' },
  when: { fact: 'assessment.baslangic_olcegi.score', op: 'gte', value: 15 },
  actions: [
    { type: 'alert_expert', severity: 'high' },
    { type: 'set_flag', flag: 'ek_destek', value: true },
  ],
});

const extraModule: Rule = parseRule({
  id: id(2),
  name: 'Ek destek modülü',
  enabled: true,
  priority: 20,
  trigger: { event: 'assessment_completed' },
  when: {
    all: [
      { fact: 'flag.ek_destek', op: 'eq', value: true },
      { not: { fact: 'enrollment.track', op: 'eq', value: 'classic_50' } },
    ],
  },
  actions: [{ type: 'add_module', moduleId: id(99) }],
});

describe('kural motoru', () => {
  it('eksik olgu koşulu sağlamaz', () => {
    expect(evaluateCondition({ fact: 'x.y', op: 'lt', value: 3 }, {})).toBe(false);
    expect(evaluateCondition({ not: { fact: 'x.y', op: 'exists' } }, {})).toBe(true);
  });

  it('tip uyuşmazlığında sayısal karşılaştırma yanlış döner', () => {
    expect(evaluateCondition({ fact: 'a', op: 'gt', value: 1 }, { a: '5' })).toBe(false);
  });

  it('in ve any', () => {
    expect(
      evaluateCondition(
        {
          any: [
            { fact: 'a', op: 'in', value: ['x', 'y'] },
            { fact: 'b', op: 'exists' },
          ],
        },
        { a: 'y' },
      ),
    ).toBe(true);
  });

  it('öncelik sırası ve aynı turda bayrak zinciri', () => {
    const r = runRules(
      [extraModule, highScore],
      { type: 'assessment_completed', ref: 'baslangic_olcegi' },
      {
        'assessment.baslangic_olcegi.score': 17,
        'enrollment.track': 'short_20',
      },
    );
    expect(r.fired.map((f) => f.ruleId)).toEqual([id(1), id(2)]);
    expect(r.actions.map((a) => a.type)).toEqual(['alert_expert', 'set_flag', 'add_module']);
    expect(r.facts['flag.ek_destek']).toBe(true);
  });

  it('başka ölçek veya kapalı kural tetiklenmez', () => {
    expect(
      runRules(
        [highScore],
        { type: 'assessment_completed', ref: 'baska' },
        { 'assessment.baslangic_olcegi.score': 20 },
      ).fired,
    ).toEqual([]);
    expect(
      runRules(
        [{ ...highScore, enabled: false }],
        { type: 'assessment_completed', ref: 'baslangic_olcegi' },
        { 'assessment.baslangic_olcegi.score': 20 },
      ).fired,
    ).toEqual([]);
  });

  it('geçersiz kurallar reddedilir', () => {
    expect(() => parseRule({ ...highScore, actions: [] })).toThrow();
    expect(() => parseRule({ ...highScore, when: { fact: 'Bad Key', op: 'exists' } })).toThrow();
    let deep: unknown = { fact: 'a', op: 'exists' };
    for (let i = 0; i < 9; i++) deep = { not: deep };
    expect(() => parseRule({ ...highScore, when: deep })).toThrow(/seviye/);
  });
});
