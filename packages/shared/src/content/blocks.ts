/**
 * Sayfa blokları: içerik editörünün yapı taşları.
 *
 * Veritabanında `blocks.type` + `blocks.props` (JSON) olarak durur; şema
 * burada. Yeni blok türü eklemek = buraya bir şema eklemek (migration yok).
 *
 * Medya dosyaları `assetKey` ile anılır (depolama anahtarı). Tam adres
 * istemci tarafında üretilir: depolama sağlayıcısı değişirse veri değişmez.
 */
import { z } from 'zod';
import { Reminder } from '../assessments/schema.js';

const AssetKey = z
  .string()
  .min(3)
  .max(256)
  .regex(/^[a-z0-9][a-z0-9/_.-]*$/, 'Geçersiz dosya anahtarı');

const TextStyle = z.object({
  align: z.enum(['start', 'center', 'end']).default('start'),
  /** Tema renginin adı (ör. "primary"); serbest hex değil, tutarlı görünüm için. */
  color: z.string().max(32).optional(),
  font: z.enum(['body', 'serif', 'display']).default('body'),
  size: z.enum(['s', 'm', 'l', 'xl']).default('m'),
});

export const TextBlock = z.object({
  type: z.literal('text'),
  props: z.object({ md: z.string().max(20_000), style: TextStyle.optional() }),
});

export const ImageBlock = z.object({
  type: z.literal('image'),
  props: z.object({
    assetKey: AssetKey,
    alt: z.string().max(300),
    /** 0–100: görselin saydamlığı (üstüne metin yazıldığında okunurluk için). */
    opacity: z.number().int().min(0).max(100).default(100),
    overlay: z.object({ md: z.string().max(2000), style: TextStyle.optional() }).optional(),
  }),
});

/** Yalnız YouTube ve Vimeo bağlantıları (gömülü oynatıcı; depolama maliyeti yok). */
export const VIDEO_EMBED_PATTERN =
  /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|embed\/|shorts\/)|youtu\.be\/|vimeo\.com\/|player\.vimeo\.com\/video\/)[A-Za-z0-9_\-/?=&.]+$/;

export const VideoBlock = z.object({
  type: z.literal('video'),
  props: z
    .object({
      /** Yüklenen MP4 dosyasının anahtarı (R2). */
      assetKey: AssetKey.optional(),
      /** Ya da YouTube / Vimeo bağlantısı. */
      embedUrl: z
        .string()
        .max(500)
        .regex(VIDEO_EMBED_PATTERN, 'Yalnız YouTube ya da Vimeo bağlantısı')
        .optional(),
      posterKey: AssetKey.optional(),
      durationSec: z
        .number()
        .int()
        .positive()
        .max(4 * 3600)
        .optional(),
      captionsKey: AssetKey.optional(),
      /** Görme/işitme engelliler için kısa açıklama. */
      alt: z.string().max(300).optional(),
    })
    .refine((p) => !!p.assetKey !== !!p.embedUrl, {
      message: 'Bir video dosyası yükleyin ya da bağlantı yapıştırın',
    }),
});

export const AudioBlock = z.object({
  type: z.literal('audio'),
  props: z.object({
    assetKey: AssetKey,
    durationSec: z
      .number()
      .int()
      .positive()
      .max(4 * 3600)
      .optional(),
    title: z.string().max(200).optional(),
  }),
});

/**
 * Ölçek: sorular ve puanlama `instrument_versions` tablosunda (bkz. assessments/).
 * Belirli bir SÜRÜME bağlanır: program yayınlandıktan sonra ölçek değişse bile
 * bu sayfadaki ölçüm aynı kalır.
 */
export const AssessmentBlock = z.object({
  type: z.literal('assessment'),
  props: z.object({
    instrumentVersionId: z.uuid(),
    /** Yalnız bu programdaki hatırlatma; yoksa ölçeğin kendi ayarı / genel varsayılan. */
    reminder: Reminder.optional(),
  }),
});

/**
 * Danışanın dolduracağı egzersiz / ödev formu (ör. duygu günlüğü). Form, ölçekler
 * gibi `instruments` tablosundadır (purpose = 'exercise') ve SÜRÜME bağlanır;
 * kayıtlar danışanın hesabında yanıt olarak saklanır. `prompt`: sayfadaki kısa giriş.
 */
export const ExerciseBlock = z.object({
  type: z.literal('exercise'),
  props: z.object({
    instrumentVersionId: z.uuid(),
    prompt: z.string().max(2000).optional(),
    /** Yalnız bu programdaki hatırlatma; yoksa formun kendi ayarı / genel varsayılan. */
    reminder: Reminder.optional(),
  }),
});

/**
 * Egzersiz: kütüphanedeki bir egzersiz programına (programs.kind = 'exercise')
 * bağlantı. Sürüme bağlanır; egzersizin ekranları danışana bu ekrandan açılır.
 */
export const PracticeBlock = z.object({
  type: z.literal('practice'),
  props: z.object({
    programVersionId: z.uuid(),
    prompt: z.string().max(2000).optional(),
    /** Yalnız bu programdaki hatırlatma; yoksa egzersizin kendi ayarı / genel varsayılan. */
    reminder: Reminder.optional(),
  }),
});

export const Block = z.discriminatedUnion('type', [
  TextBlock,
  ImageBlock,
  VideoBlock,
  AudioBlock,
  AssessmentBlock,
  ExerciseBlock,
  PracticeBlock,
]);
export type Block = z.infer<typeof Block>;
export type BlockType = Block['type'];
export const BLOCK_TYPES = Block.options.map((o) => o.shape.type.value) as BlockType[];
