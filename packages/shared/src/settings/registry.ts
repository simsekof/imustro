/**
 * Ayar kayıt defteri (registry).
 *
 * Kodda sabit sayı yok: her süre, gün, sınır burada TANIMLANIR ama DEĞERİ
 * veritabanındaki `settings` tablosundan gelir. Buradaki `default` yalnızca
 * veritabanında hiç kayıt yoksa kullanılan güvenli başlangıç değeridir.
 *
 * Yeni ayar eklemek = bu listeye bir girdi eklemek. Yönetici paneli ayar
 * ekranını bu tanımlardan kendisi üretir; ayrı ekran yazmak gerekmez.
 *
 * Fiyatlar ve gelir paylaşım oranları burada DEĞİL: onlar tarihli
 * `price_lists` ve `revenue_splits` tablolarındadır (bkz. money/).
 */
import { z } from 'zod';

/**
 * Bir ayarın geçerli olabileceği kapsamlar, darından genişine (öncelik sırası).
 * Uzman kendi tercihini, klinik (çalışma alanı) kendi varsayılanını koyar;
 * ikisi de yoksa platformun seans türü ve genel değeri geçerlidir.
 */
export const SETTING_SCOPES = [
  'project',
  'program',
  'expert',
  'workspace',
  'track',
  'global',
] as const;
export type SettingScope = (typeof SETTING_SCOPES)[number];

export type SettingUnit = 'day' | 'minute' | 'week' | 'count' | 'none';

interface BaseDef<T> {
  /** Panelde gruplama için. */
  category: 'reminders' | 'sessions' | 'enrollment' | 'payments' | 'notifications' | 'assessments';
  label: string;
  description: string;
  unit: SettingUnit;
  default: T;
  /** Bu ayarın hangi kapsamlarda ezilebileceği. `global` her zaman vardır. */
  scopes: readonly SettingScope[];
}

export type SettingDef =
  | (BaseDef<number> & { type: 'int'; min: number; max: number })
  | (BaseDef<boolean> & { type: 'boolean' })
  | (BaseDef<string> & { type: 'enum'; options: readonly string[] })
  | (BaseDef<readonly number[]> & {
      type: 'int_list';
      min: number;
      max: number;
      maxItems: number;
    });

const ALL_SCOPES = SETTING_SCOPES;

export const SETTINGS = {
  'reminders.client_nudge_day': {
    type: 'int',
    category: 'reminders',
    label: 'Danışana egzersiz hatırlatması',
    description: 'Seanstan sonraki kaçıncı gün, egzersiz yapılmadıysa danışana hatırlatma gider.',
    unit: 'day',
    default: 3,
    min: 1,
    max: 14,
    scopes: ALL_SCOPES,
  },
  'reminders.expert_alert_day': {
    type: 'int',
    category: 'reminders',
    label: 'Uzmana uyarı',
    description:
      'Seanstan sonraki kaçıncı gün, egzersiz hâlâ yapılmadıysa uzmana uyarı ve şablon mesaj gider. Danışan hatırlatmasından sonra olmalı.',
    unit: 'day',
    default: 4,
    min: 2,
    max: 14,
    scopes: ALL_SCOPES,
  },
  'reminders.inactivity_days': {
    type: 'int',
    category: 'reminders',
    label: 'Hareketsizlik hatırlatması',
    description:
      'Danışan bu kadar gün uygulamayı açmazsa widget ve bildirimle nazikçe hatırlatılır.',
    unit: 'day',
    default: 3,
    min: 1,
    max: 30,
    scopes: ALL_SCOPES,
  },
  'notifications.max_per_day': {
    type: 'int',
    category: 'notifications',
    label: 'Günlük en fazla bildirim',
    description:
      'Seans hatırlatmaları hariç, bir danışana bir günde gidebilecek en fazla bildirim.',
    unit: 'count',
    default: 1,
    min: 0,
    max: 5,
    scopes: ['project', 'global'],
  },
  'sessions.reminder_offsets_minutes': {
    type: 'int_list',
    category: 'sessions',
    label: 'Seans hatırlatma zamanları',
    description: 'Seanstan kaç dakika önce hatırlatma gideceği (ör. 1440 = 24 saat).',
    unit: 'minute',
    default: [1440, 15],
    min: 5,
    max: 10080,
    maxItems: 4,
    scopes: ['project', 'global'],
  },
  'sessions.expert_buffer_minutes': {
    type: 'int',
    category: 'sessions',
    label: 'Uzman için seanslar arası tampon',
    description: 'Bir uzmanın art arda iki seansı arasında boş kalacak süre.',
    unit: 'minute',
    default: 10,
    min: 0,
    max: 60,
    scopes: ['global'],
  },
  'sessions.free_reschedules_per_week': {
    type: 'int',
    category: 'sessions',
    label: 'Ücretsiz erteleme hakkı',
    description: 'Aynı hafta içinde ücretsiz yapılabilecek erteleme sayısı.',
    unit: 'count',
    default: 1,
    min: 0,
    max: 3,
    scopes: ALL_SCOPES,
  },
  'enrollment.max_freeze_weeks': {
    type: 'int',
    category: 'enrollment',
    label: 'En fazla dondurma',
    description: 'Programın bir kerede en fazla kaç hafta dondurulabileceği.',
    unit: 'week',
    default: 2,
    min: 0,
    max: 8,
    scopes: ALL_SCOPES,
  },
  'enrollment.free_week_repeats': {
    type: 'int',
    category: 'enrollment',
    label: 'Ücretsiz hafta tekrarı',
    description:
      'Uzman haftanın hedeflerinin karşılanmadığına karar verdiğinde, program boyunca ücretsiz tekrar edilebilecek hafta sayısı. Sonrakiler ücretlidir.',
    unit: 'count',
    default: 1,
    min: 0,
    max: 12,
    scopes: ALL_SCOPES,
  },
  'assessments.share_results_default': {
    type: 'boolean',
    category: 'assessments',
    label: 'Ölçek sonucunu danışanla paylaş',
    description:
      'Yeni ölçek atamalarında puanın danışana gösterilmesi varsayılan olarak açık mı olsun? Uzman her atamada değiştirebilir.',
    unit: 'none',
    default: false,
    scopes: ['expert', 'workspace', 'global'],
  },
  'assessments.default_repeat_days': {
    type: 'int',
    category: 'assessments',
    label: 'Tekrarlı ölçüm aralığı',
    description: 'Gelişimi izlemek için tekrarlanan ölçeklerde önerilen varsayılan aralık (gün).',
    unit: 'day',
    default: 14,
    min: 1,
    max: 365,
    scopes: ['expert', 'workspace', 'global'],
  },
  'payments.payout_cycle': {
    type: 'enum',
    category: 'payments',
    label: 'Uzman ödeme döngüsü',
    description: 'Tamamlanan seansların hak edişinin uzmana ne sıklıkla aktarılacağı.',
    unit: 'none',
    default: 'biweekly',
    options: ['weekly', 'biweekly'],
    scopes: ['global'],
  },
} as const satisfies Record<string, SettingDef>;

export type SettingKey = keyof typeof SETTINGS;

type ValueOf<D> = D extends { type: 'int' }
  ? number
  : D extends { type: 'boolean' }
    ? boolean
    : D extends { type: 'enum'; options: readonly (infer O)[] }
      ? O
      : D extends { type: 'int_list' }
        ? readonly number[]
        : never;

export type SettingValue<K extends SettingKey> = ValueOf<(typeof SETTINGS)[K]>;

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS, key);
}

/** Bir ayar tanımından değer doğrulama şeması üretir (panel ve sunucu aynı kuralı kullanır). */
export function settingSchema(def: SettingDef): z.ZodType {
  switch (def.type) {
    case 'int':
      return z.number().int().min(def.min).max(def.max);
    case 'boolean':
      return z.boolean();
    case 'enum':
      return z.enum(def.options as [string, ...string[]]);
    case 'int_list':
      return z.array(z.number().int().min(def.min).max(def.max)).max(def.maxItems);
  }
}

/**
 * Ayarlar arası tutarlılık kuralları. Panel kaydetmeden önce, sunucu da
 * yazmadan önce çağırır. Hata mesajları kullanıcıya gösterilecek Türkçe metindir.
 */
export function checkSettingInvariants(
  get: <K extends SettingKey>(k: K) => SettingValue<K>,
): string[] {
  const errors: string[] = [];
  if (get('reminders.expert_alert_day') <= get('reminders.client_nudge_day')) {
    errors.push('Uzmana uyarı günü, danışan hatırlatma gününden sonra olmalı.');
  }
  return errors;
}
