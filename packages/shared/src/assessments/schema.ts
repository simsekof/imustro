/**
 * Ölçme aracı (ölçek, anket) tanımı.
 *
 * Bir ölçek sürümünün tüm soruları ve puanlama kuralı tek bir JSON'da durur
 * (`instrument_versions.definition`). Yayınlanınca dondurulur. Veritabanı
 * yayınlarken aynı kuralları `internal.validate_instrument` ile denetler;
 * bu şema panelin ölçek oluşturucusunda anlık doğrulama içindir.
 */
import { z } from 'zod';

const ItemId = z.string().regex(/^[a-z0-9_]{1,32}$/, 'Soru kimliği: küçük harf, rakam, alt çizgi');
const ScaleCode = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, 'Alt ölçek kodu: küçük harfle başlar');

const Option = z.object({ value: z.number(), label: z.string().min(1).max(200) });

const Base = {
  id: ItemId,
  text: z.string().min(1).max(1000),
  /** Varsayılan: zorunlu. */
  required: z.boolean().optional(),
  /** Bu sorudan önce yeni bir bölüm başlar (başlığı). Danışan formu bölüm bölüm doldurur. */
  section: z.string().min(1).max(200).optional(),
};

export const ChoiceItem = z.object({
  ...Base,
  type: z.literal('single_choice'),
  options: z.array(Option).min(2).max(20),
  /** Ters puanlanan madde: (en küçük + en büyük) − seçilen değer. */
  reverse: z.boolean().optional(),
  /** Görünüm: 'checkbox' = iki seçenekli (Hayır 0 / Evet 1) onay kutusu. */
  display: z.enum(['list', 'checkbox']).optional(),
});
export const MultiChoiceItem = z.object({
  ...Base,
  type: z.literal('multi_choice'),
  options: z.array(Option).min(2).max(20),
});
export const NumberItem = z
  .object({
    ...Base,
    type: z.literal('number'),
    min: z.number(),
    max: z.number(),
    /** Görünüm: 'slider' = kaydırıcı (ör. 0–10). */
    display: z.enum(['input', 'slider']).optional(),
  })
  .refine((i) => i.min < i.max, { message: 'min, max değerinden küçük olmalı' });
export const TextItem = z.object({
  ...Base,
  type: z.literal('text'),
  /** Uzun not alanı (çok satırlı). */
  multiline: z.boolean().optional(),
});

export const InstrumentItem = z.union([ChoiceItem, MultiChoiceItem, NumberItem, TextItem]);
export type InstrumentItem = z.infer<typeof InstrumentItem>;

const Method = z.enum(['sum', 'mean']);

export const InstrumentDefinition = z
  .object({
    /** Egzersiz formları için danışana gösterilen yönerge. */
    instructions: z.string().max(4000).optional(),
    items: z.array(InstrumentItem).min(1).max(200),
    scoring: z
      .object({
        /** Belirtilmezse puanlanan tüm soruların toplamı. */
        total: z.object({ method: Method, items: z.array(ItemId).optional() }).optional(),
        subscales: z
          .array(
            z.object({
              code: ScaleCode,
              name: z.string().min(1).max(200),
              method: Method,
              items: z.array(ItemId).min(1),
            }),
          )
          .max(20)
          .optional(),
        /** Kesme aralıkları: puan bu aralıktaysa etiket (ör. "Hafif"). İlk eşleşen kazanır. */
        bands: z
          .array(
            z.object({
              scale: z.string().default('total'),
              min: z.number(),
              max: z.number(),
              label: z.string().min(1).max(100),
              /** 0 = olağan; büyüdükçe dikkat gerektirir (renk ve uyarılar için). */
              level: z.number().int().min(0).max(5).default(0),
            }),
          )
          .max(50)
          .optional(),
      })
      .optional(),
  })
  .superRefine((d, ctx) => {
    const ids = new Set<string>();
    for (const item of d.items) {
      if (ids.has(item.id))
        ctx.addIssue({ code: 'custom', message: `Aynı soru kimliği iki kez: ${item.id}` });
      ids.add(item.id);
    }
    const scales = new Set(['total']);
    for (const s of d.scoring?.subscales ?? []) {
      if (scales.has(s.code))
        ctx.addIssue({ code: 'custom', message: `Tekrarlı alt ölçek kodu: ${s.code}` });
      scales.add(s.code);
      for (const ref of s.items)
        if (!ids.has(ref))
          ctx.addIssue({
            code: 'custom',
            message: `Alt ölçek ${s.code} olmayan soruya bağlı: ${ref}`,
          });
    }
    for (const ref of d.scoring?.total?.items ?? [])
      if (!ids.has(ref))
        ctx.addIssue({ code: 'custom', message: `Toplam puan olmayan soruya bağlı: ${ref}` });
    for (const b of d.scoring?.bands ?? []) {
      if (!scales.has(b.scale))
        ctx.addIssue({ code: 'custom', message: `Aralık olmayan ölçeğe bağlı: ${b.scale}` });
      if (b.min > b.max)
        ctx.addIssue({ code: 'custom', message: `Aralıkta min > max: ${b.label}` });
    }
  });
export type InstrumentDefinition = z.infer<typeof InstrumentDefinition>;

/** Yanıtlar: soru id → seçilen değer | değerler | sayı | metin. */
export type Answers = Readonly<
  Record<string, number | readonly number[] | string | null | undefined>
>;

/** Ölçek mi, egzersiz / ödev formu mu (instruments.purpose). */
export const InstrumentPurpose = z.enum(['assessment', 'exercise']);
export type InstrumentPurpose = z.infer<typeof InstrumentPurpose>;

/**
 * Hatırlatma (instruments.exercise_settings.reminder ve assignments.reminder).
 * Saat danışanın yerel saatidir; günlük bildirim sınırı gönderimde uygulanır.
 * Veritabanındaki internal.valid_reminder ile aynı kurallar.
 */
export const Reminder = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('none'), clientCanChange: z.boolean().optional() }),
  z.object({
    mode: z.literal('daily'),
    time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    clientCanChange: z.boolean().optional(),
  }),
  z.object({
    mode: z.literal('weekdays'),
    time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    /** 1 = Pazartesi … 7 = Pazar */
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    clientCanChange: z.boolean().optional(),
  }),
  z.object({
    mode: z.literal('after_session'),
    time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    afterDays: z.number().int().min(0).max(14),
    clientCanChange: z.boolean().optional(),
  }),
]);
export type Reminder = z.infer<typeof Reminder>;

export const ExerciseSettings = z.object({
  reminder: Reminder.optional(),
  /** Varsayılan: açık. Kapalıysa personel yalnız doldurulduğunu görür. */
  shareWithExpert: z.boolean().optional(),
});
export type ExerciseSettings = z.infer<typeof ExerciseSettings>;

/** Soruları bölümlere ayırır (ilk sorunun bölümü yoksa başlıksız ilk bölüm). */
export function formSections<T extends { section?: string | undefined }>(
  items: readonly T[],
): { title: string | null; items: T[] }[] {
  const out: { title: string | null; items: T[] }[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (!last || it.section) out.push({ title: it.section ?? null, items: [it] });
    else last.items.push(it);
  }
  return out;
}
