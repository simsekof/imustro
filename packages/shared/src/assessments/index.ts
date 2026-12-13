/**
 * Ölçme araçları: tanım şeması, yanıt doğrulama ve puanlama.
 *
 * Gerçek puan VERİTABANINDA hesaplanır (internal.score_assessment); istemcinin
 * gönderdiği puana güvenilmez. Bu dosyadaki aynı kurallar:
 *  - panelde ölçek editörünün formu doğrulaması ve canlı önizleme,
 *  - test verisi üretecinin hazır yanıt puanlaması
 * için kullanılır. İki uygulamanın aynı sonucu verdiği veritabanı testinde
 * (supabase/tests/30_tenancy_tests.sql) ve buradaki testlerde aynı örnekle sınanır.
 *
 * Telif: ölçek metinleri lisansa tabi olabilir. Kütüphaneye yalnız kamu malı
 * ya da izni alınmış ölçekler eklenir; kaynak `assessments.source_note`'ta yazar.
 */
import { z } from 'zod';

const Id = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, 'Küçük harf, rakam, alt çizgi');

const Option = z.object({ value: z.number(), label: z.string().min(1).max(300) });

const ChoiceItem = z.object({
  id: Id,
  type: z.literal('choice'),
  text: z.string().min(1).max(2000),
  options: z.array(Option).min(2).max(20),
  /** Ters puanlanan madde: puan = en küçük + en büyük seçenek değeri − verilen değer. */
  reverse: z.boolean().optional(),
  required: z.boolean().optional(),
});
const NumberItem = z.object({
  id: Id,
  type: z.literal('number'),
  text: z.string().min(1).max(2000),
  min: z.number(),
  max: z.number(),
  required: z.boolean().optional(),
});
const TextItem = z.object({
  id: Id,
  type: z.literal('text'),
  text: z.string().min(1).max(2000),
  required: z.boolean().optional(),
});
export const AssessmentItem = z.discriminatedUnion('type', [ChoiceItem, NumberItem, TextItem]);
export type AssessmentItem = z.infer<typeof AssessmentItem>;

export const ScoreBand = z.object({
  min: z.number(),
  max: z.number(),
  label: z.string().min(1).max(100),
  /** Bu aralıktaki puan uzmana uyarı olarak işaretlenir. */
  flag: z.boolean().optional(),
});
export type ScoreBand = z.infer<typeof ScoreBand>;

export const Scale = z.object({
  code: Id,
  label: z.string().min(1).max(200),
  method: z.enum(['sum', 'mean']),
  items: z.array(Id).min(1).max(200),
  bands: z.array(ScoreBand).max(10).optional(),
});
export type Scale = z.infer<typeof Scale>;

export const AssessmentDefinition = z
  .object({
    instructions: z.string().max(4000).optional(),
    items: z.array(AssessmentItem).min(1).max(200),
    scales: z.array(Scale).max(20).optional(),
  })
  .superRefine((d, ctx) => {
    const ids = new Set<string>();
    const scored = new Set<string>();
    d.items.forEach((it, i) => {
      if (ids.has(it.id))
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'id'],
          message: 'Soru kimliği tekrar ediyor',
        });
      ids.add(it.id);
      if (it.type === 'choice') {
        if (new Set(it.options.map((o) => o.value)).size !== it.options.length)
          ctx.addIssue({
            code: 'custom',
            path: ['items', i],
            message: 'Seçenek değerleri tekrar ediyor',
          });
        scored.add(it.id);
      }
      if (it.type === 'number') {
        if (it.min >= it.max)
          ctx.addIssue({
            code: 'custom',
            path: ['items', i],
            message: 'En az, en çoktan küçük olmalı',
          });
        scored.add(it.id);
      }
    });
    const codes = new Set<string>();
    d.scales?.forEach((s, si) => {
      if (codes.has(s.code))
        ctx.addIssue({
          code: 'custom',
          path: ['scales', si, 'code'],
          message: 'Alt ölçek kodu tekrar ediyor',
        });
      codes.add(s.code);
      for (const ref of s.items)
        if (!scored.has(ref))
          ctx.addIssue({
            code: 'custom',
            path: ['scales', si, 'items'],
            message: `Puanlanabilir olmayan soru: ${ref}`,
          });
      let prevMax: number | undefined;
      s.bands?.forEach((b, bi) => {
        if (b.min > b.max || (prevMax !== undefined && b.min <= prevMax))
          ctx.addIssue({
            code: 'custom',
            path: ['scales', si, 'bands', bi],
            message: 'Puan aralıkları artan sırada ve çakışmasız olmalı',
          });
        prevMax = b.max;
      });
    });
  });
export type AssessmentDefinition = z.infer<typeof AssessmentDefinition>;

export type Answers = Readonly<Record<string, number | string | null | undefined>>;

const isRequired = (it: AssessmentItem): boolean => it.required ?? it.type !== 'text';

/** Yanıtları doğrular; hata mesajları kullanıcıya gösterilecek Türkçe metindir. Boş dizi = geçerli. */
export function validateAnswers(def: AssessmentDefinition, answers: Answers): string[] {
  const errors: string[] = [];
  const byId = new Map(def.items.map((it) => [it.id, it]));
  for (const k of Object.keys(answers)) if (!byId.has(k)) errors.push(`Ölçekte olmayan soru: ${k}`);
  for (const it of def.items) {
    const v = answers[it.id];
    if (v === undefined || v === null) {
      if (isRequired(it)) errors.push(`Yanıtlanmamış soru: ${it.id}`);
      continue;
    }
    if (it.type === 'choice' && (typeof v !== 'number' || !it.options.some((o) => o.value === v)))
      errors.push(`Geçersiz seçenek: ${it.id}`);
    if (it.type === 'number' && (typeof v !== 'number' || v < it.min || v > it.max))
      errors.push(`Sayı aralık dışında: ${it.id}`);
    if (it.type === 'text' && (typeof v !== 'string' || v.length > 4000))
      errors.push(`Metin yanıt geçersiz: ${it.id}`);
  }
  return errors;
}

export interface ScaleScore {
  score: number | null;
  answered: number;
  band: string | null;
  flag: boolean;
}

/** Veritabanındaki internal.score_assessment ile aynı hesap. */
export function scoreAssessment(
  def: AssessmentDefinition,
  answers: Answers,
): Record<string, ScaleScore> {
  const byId = new Map(def.items.map((it) => [it.id, it]));
  const out: Record<string, ScaleScore> = {};
  for (const s of def.scales ?? []) {
    let total = 0;
    let n = 0;
    for (const id of s.items) {
      const it = byId.get(id);
      const raw = answers[id];
      if (!it || typeof raw !== 'number') continue;
      let v = raw;
      if (it.type === 'choice' && it.reverse) {
        const vals = it.options.map((o) => o.value);
        v = Math.min(...vals) + Math.max(...vals) - v;
      }
      total += v;
      n++;
    }
    const score =
      n === 0 ? null : s.method === 'mean' ? Math.round((total / n) * 100) / 100 : total;
    const band =
      score === null ? undefined : s.bands?.find((b) => score >= b.min && score <= b.max);
    out[s.code] = { score, answered: n, band: band?.label ?? null, flag: band?.flag ?? false };
  }
  return out;
}

/** Bir gelişim serisindeki ilk ve son puan arasındaki değişim (grafik özeti için). */
export function scoreChange(points: readonly { score: number | null }[]): number | null {
  const scored = points.filter((p): p is { score: number } => p.score !== null);
  const first = scored[0];
  const last = scored[scored.length - 1];
  if (!first || !last || scored.length < 2) return null;
  return Math.round((last.score - first.score) * 100) / 100;
}
