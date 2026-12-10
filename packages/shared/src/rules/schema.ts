/**
 * Dallanma kuralları: "koşul + eylem" olarak VERİDE saklanır (rules tablosu, JSON).
 *
 * Örnek: "Başlangıç ölçeği puanı 15 ve üstüyse uzmana uyarı gönder ve
 * ek modülü aç." Kural eklemek/değiştirmek kod değişikliği gerektirmez.
 *
 * MVP panelinde basit bir form bu yapıyı üretir; ileride gelişmiş kural
 * editörü aynı yapıyı üretir, veri göçü gerekmez.
 */
import { z } from 'zod';

/** Kural koşullarının iç içe derinlik sınırı (kötüye kullanım ve hataya karşı). */
export const MAX_CONDITION_DEPTH = 8;

/**
 * Olgu (fact) anahtarı: noktalı yol.
 * Örn: "assessment.baslangic_olcegi.score", "assessment.baslangic_olcegi.q3",
 * "enrollment.week", "enrollment.track", "flag.ek_destek".
 */
export const FactKey = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/, 'Geçersiz olgu anahtarı');

export const FactValue = z.union([z.number(), z.string(), z.boolean()]);
export type FactValue = z.infer<typeof FactValue>;
export type Facts = Readonly<Record<string, FactValue | undefined>>;

const Comparison = z.discriminatedUnion('op', [
  z.object({ fact: FactKey, op: z.enum(['eq', 'neq']), value: FactValue }),
  z.object({ fact: FactKey, op: z.enum(['gt', 'gte', 'lt', 'lte']), value: z.number() }),
  z.object({ fact: FactKey, op: z.literal('in'), value: z.array(FactValue).min(1).max(50) }),
  z.object({ fact: FactKey, op: z.literal('exists') }),
]);
export type Comparison = z.infer<typeof Comparison>;

export type Condition =
  | Comparison
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export const Condition: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    Comparison,
    z.object({ all: z.array(Condition).min(1).max(20) }),
    z.object({ any: z.array(Condition).min(1).max(20) }),
    z.object({ not: Condition }),
  ]),
);

const Uuid = z.uuid();

export const Action = z.discriminatedUnion('type', [
  /** Normalde gizli bir sayfayı danışana göster. */
  z.object({ type: z.literal('show_page'), pageId: Uuid }),
  /** Bir sayfayı danışanın yolculuğundan çıkar. */
  z.object({ type: z.literal('skip_page'), pageId: Uuid }),
  /** Danışanın programına ek bir modül ekle. */
  z.object({ type: z.literal('add_module'), moduleId: Uuid }),
  /** Uzmana (ve yüksek önemde yöneticiye) uyarı gönder. */
  z.object({
    type: z.literal('alert_expert'),
    severity: z.enum(['info', 'high']),
    /** Uyarı metni şablonunun kodu (message_templates). */
    templateCode: z.string().max(64).optional(),
  }),
  /** Sonraki kuralların okuyabileceği bir bayrak koy (flag.<ad>). */
  z.object({
    type: z.literal('set_flag'),
    flag: z.string().regex(/^[a-z][a-z0-9_]*$/),
    value: z.boolean(),
  }),
]);
export type Action = z.infer<typeof Action>;

export const RULE_EVENTS = [
  'assessment_completed',
  'week_opened',
  'session_completed',
  'enrollment_started',
] as const;
export const RuleEvent = z.enum(RULE_EVENTS);
export type RuleEvent = z.infer<typeof RuleEvent>;

export const Rule = z.object({
  id: Uuid,
  name: z.string().min(1).max(200),
  enabled: z.boolean(),
  /** Küçük sayı önce çalışır. */
  priority: z.number().int().min(0).max(1000),
  trigger: z.object({
    event: RuleEvent,
    /** İsteğe bağlı: yalnızca bu ölçek / hafta için (ör. ölçek kodu). */
    ref: z.string().max(64).optional(),
  }),
  when: Condition,
  actions: z.array(Action).min(1).max(10),
});
export type Rule = z.infer<typeof Rule>;

export function conditionDepth(c: Condition): number {
  if ('all' in c) return 1 + Math.max(...c.all.map(conditionDepth));
  if ('any' in c) return 1 + Math.max(...c.any.map(conditionDepth));
  if ('not' in c) return 1 + conditionDepth(c.not);
  return 1;
}

/** Kuralı doğrular; panel kaydetmeden, sunucu yazmadan önce çağırır. */
export function parseRule(input: unknown): Rule {
  const rule = Rule.parse(input);
  if (conditionDepth(rule.when) > MAX_CONDITION_DEPTH) {
    throw new Error(`Kural koşulu en fazla ${MAX_CONDITION_DEPTH} seviye iç içe olabilir.`);
  }
  return rule;
}
