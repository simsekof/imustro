/**
 * Kural motoru: saf fonksiyon, yan etkisi yok.
 *
 * Girdi: kurallar + tetikleyen olay + olgular. Çıktı: uygulanacak eylemler.
 * Eylemleri uygulamak (sayfa göster, uzmana uyarı yaz) çağıranın işidir;
 * böylece motor mobilde, panelde ve sunucuda aynen çalışır ve kolay test edilir.
 *
 * `set_flag` eylemi aynı değerlendirme turunda sonraki kurallara görünür:
 * kurallar öncelik sırasıyla tek geçişte çalışır (döngü yok, sonsuz zincir yok).
 */
import type { Action, Comparison, Condition, Facts, FactValue, Rule, RuleEvent } from './schema.js';

function compare(c: Comparison, facts: Facts): boolean {
  const actual = facts[c.fact];
  if (c.op === 'exists') return actual !== undefined;
  if (actual === undefined) return false; // eksik olgu: koşul sağlanmaz
  switch (c.op) {
    case 'eq':
      return actual === c.value;
    case 'neq':
      return actual !== c.value;
    case 'in':
      return c.value.includes(actual);
    case 'gt':
      return typeof actual === 'number' && actual > c.value;
    case 'gte':
      return typeof actual === 'number' && actual >= c.value;
    case 'lt':
      return typeof actual === 'number' && actual < c.value;
    case 'lte':
      return typeof actual === 'number' && actual <= c.value;
  }
}

export function evaluateCondition(c: Condition, facts: Facts): boolean {
  if ('all' in c) return c.all.every((x) => evaluateCondition(x, facts));
  if ('any' in c) return c.any.some((x) => evaluateCondition(x, facts));
  if ('not' in c) return !evaluateCondition(c.not, facts);
  return compare(c, facts);
}

export interface FiredRule {
  ruleId: string;
  actions: Action[];
}

export interface RuleRunResult {
  fired: FiredRule[];
  /** Tüm tetiklenen kuralların eylemleri, öncelik sırasıyla. */
  actions: Action[];
  /** Tur sonundaki olgular (set_flag etkileri dahil); yolculuk günlüğüne yazılır. */
  facts: Facts;
}

export function runRules(
  rules: readonly Rule[],
  event: { type: RuleEvent; ref?: string },
  initialFacts: Facts,
): RuleRunResult {
  const facts: Record<string, FactValue | undefined> = { ...initialFacts };
  const ordered = rules
    .filter((r) => r.enabled && r.trigger.event === event.type)
    .filter((r) => r.trigger.ref === undefined || r.trigger.ref === event.ref)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  const fired: FiredRule[] = [];
  const actions: Action[] = [];
  for (const rule of ordered) {
    if (!evaluateCondition(rule.when, facts)) continue;
    fired.push({ ruleId: rule.id, actions: rule.actions });
    for (const a of rule.actions) {
      actions.push(a);
      if (a.type === 'set_flag') facts[`flag.${a.flag}`] = a.value;
    }
  }
  return { fired, actions, facts };
}
