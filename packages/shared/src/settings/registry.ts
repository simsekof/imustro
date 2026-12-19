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
import { MOOD_CATALOG, MOOD_KEYS } from '../domain/mood.js';

/**
 * Bir ayarın geçerli olabileceği kapsamlar, darından genişine.
 * Uzman kendi tercihini, klinik (çalışma alanı) kendi varsayılanını ezer.
 */
export const SETTING_SCOPES = [
  'expert',
  'project',
  'program',
  'track',
  'workspace',
  'global',
] as const;
export type SettingScope = (typeof SETTING_SCOPES)[number];

export type SettingUnit = 'day' | 'minute' | 'week' | 'count' | 'none';

interface BaseDef<T> {
  /** Panelde gruplama için. */
  category:
    | 'reminders'
    | 'sessions'
    | 'enrollment'
    | 'payments'
    | 'notifications'
    | 'assessments'
    | 'team'
    | 'ai'
    | 'media'
    | 'client_app'
    | 'privacy';
  label: string;
  description: string;
  unit: SettingUnit;
  default: T;
  /** Bu ayarın hangi kapsamlarda ezilebileceği. `global` her zaman vardır. */
  scopes: readonly SettingScope[];
  /** Kategori içinde alt kart (ör. hatırlatmalarda içerik türü). */
  group?: string;
}

export type SettingDef =
  | (BaseDef<number> & { type: 'int'; min: number; max: number })
  | (BaseDef<boolean> & { type: 'boolean' })
  | (BaseDef<string> & {
      type: 'enum';
      options: readonly string[];
      /** Panelde gösterilecek Türkçe adlar (yoksa değerin kendisi). */
      optionLabels?: Readonly<Record<string, string>>;
    })
  /** Günün saati 'SS:DD' (danışanın yerel saati). */
  | (BaseDef<string> & { type: 'time' })
  /** Serbest metin (danışana gösterilen açıklamalar gibi). */
  | (BaseDef<string> & { type: 'text'; maxLength: number; allowEmpty?: boolean })
  /** Sabit bir seçenek kümesinden sıralı seçim (ör. gösterilecek duygular). */
  | (BaseDef<readonly string[]> & {
      type: 'enum_list';
      options: readonly string[];
      optionLabels?: Readonly<Record<string, string>>;
      minItems: number;
      maxItems: number;
    })
  | (BaseDef<readonly number[]> & {
      type: 'int_list';
      min: number;
      max: number;
      /** En az kaç değer (yoksa 0: liste boş bırakılabilir). */
      minItems?: number;
      maxItems: number;
      /** Panelde "+ {itemLabel} ekle" düğmesi için (ör. 'Hatırlatma'). */
      itemLabel?: string;
      /** Birimden sonra gösterilen kısa ek (ör. 'önce' → "24 saat önce"). */
      itemSuffix?: string;
    });

/** Yapay zekâ içe aktarmada seçilebilecek modeller (veritabanı da aynı listeyi denetler). */
export const AI_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;

/** Uzmanın kişisel tercihi olmayan, danışan sürecine ait ayarlar. */
const PROCESS_SCOPES = ['project', 'program', 'track', 'workspace', 'global'] as const;
/** Danışan sürecine ait ama uzmanın kendi varsayılanını seçebildiği ayarlar. */
const EXPERT_PROCESS_SCOPES = ['expert', ...PROCESS_SCOPES] as const;

/**
 * Uzmanın "Ayarlarım" sayfasında kendisi için değiştirebildiği ayarlar.
 * Klinik her birini "Uzmanlar değiştiremez" diye kilitleyebilir (team.expert_locked).
 * Sunucu da aynı listeyi uygular (internal.expert_setting_rule, test eşitliği denetler).
 */
export const EXPERT_EDITABLE_KEYS = [
  'sessions.durations',
  'sessions.expert_buffer_minutes',
  'sessions.offers_intake',
  'sessions.intake_minutes',
  'sessions.video_join_before_minutes',
  'sessions.reminder_offsets_minutes',
  'reminders.exercise_mode',
  'reminders.exercise_after_days',
  'reminders.exercise_time',
  'reminders.form_mode',
  'reminders.form_after_days',
  'reminders.form_time',
  'reminders.assessment_mode',
  'reminders.assessment_after_days',
  'reminders.assessment_time',
  'assessments.show_scores_to_client',
  'assessments.overdue_days',
  'intake.mode',
  'booking.client_mode',
  'booking.client_min_hours',
  'booking.client_max_days',
  'booking.client_max_open',
  'booking.request_hours',
  'booking.public_listed',
] as const;

/** Uzmanın kendi kapsamında tuttuğu, kendine özel ekranı olan ayarlar (kilitlenmez). */
export const EXPERT_OWNED_KEYS = ['messages.expert_open'] as const;

/** İçerik türü başına hatırlatma varsayılanı (ne zaman, kaç gün sonra, saat). */
export const REMINDER_MODE_LABELS = {
  none: 'Hatırlatma yok',
  daily: 'Her gün (o gün yapılmadıysa)',
  after_session: 'Seanstan / atamadan birkaç gün sonra',
} as const;

function reminderDefaults<T extends 'exercise' | 'form' | 'assessment'>(
  kind: T,
  group: string,
  mode: keyof typeof REMINDER_MODE_LABELS,
  afterDays: number,
  time: string,
) {
  return {
    [`reminders.${kind}_mode`]: {
      type: 'enum',
      category: 'reminders',
      group,
      label: 'Ne zaman hatırlatılsın',
      description:
        'İçeriğin kendi hatırlatması yoksa kullanılan varsayılan. Programa eklerken o programa özel değiştirilebilir.',
      unit: 'none',
      default: mode,
      options: ['none', 'daily', 'after_session'],
      optionLabels: REMINDER_MODE_LABELS,
      scopes: EXPERT_PROCESS_SCOPES,
    },
    [`reminders.${kind}_after_days`]: {
      type: 'int',
      category: 'reminders',
      group,
      label: 'Kaç gün sonra',
      description: '"Seanstan / atamadan sonra" seçiliyse: seans ya da atamadan kaç gün sonra.',
      unit: 'day',
      default: afterDays,
      min: 0,
      max: 14,
      scopes: EXPERT_PROCESS_SCOPES,
    },
    [`reminders.${kind}_time`]: {
      type: 'time',
      category: 'reminders',
      group,
      label: 'Saat',
      description: 'Danışanın yerel saatiyle.',
      unit: 'none',
      default: time,
      scopes: EXPERT_PROCESS_SCOPES,
    },
  } as {
    [K in `reminders.${T}_mode`]: BaseDef<string> & {
      type: 'enum';
      options: readonly ['none', 'daily', 'after_session'];
      optionLabels: typeof REMINDER_MODE_LABELS;
    };
  } & { [K in `reminders.${T}_after_days`]: BaseDef<number> & { type: 'int'; min: 0; max: 14 } } & {
    [K in `reminders.${T}_time`]: BaseDef<string> & { type: 'time' };
  };
}

export const SETTINGS = {
  'reminders.client_nudge_day': {
    type: 'int',
    category: 'reminders',
    group: 'Programlar',
    label: 'Danışana egzersiz hatırlatması',
    description: 'Seanstan sonraki kaçıncı gün, egzersiz yapılmadıysa danışana hatırlatma gider.',
    unit: 'day',
    default: 3,
    min: 1,
    max: 14,
    scopes: PROCESS_SCOPES,
  },
  'reminders.expert_alert_day': {
    type: 'int',
    category: 'reminders',
    group: 'Programlar',
    label: 'Uzmana uyarı',
    description:
      'Seanstan sonraki kaçıncı gün, egzersiz hâlâ yapılmadıysa uzmana uyarı ve şablon mesaj gider. Danışan hatırlatmasından sonra olmalı.',
    unit: 'day',
    default: 4,
    min: 2,
    max: 14,
    scopes: PROCESS_SCOPES,
  },
  'reminders.inactivity_days': {
    type: 'int',
    category: 'reminders',
    group: 'Programlar',
    label: 'Hareketsizlik hatırlatması',
    description:
      'Danışan bu kadar gün uygulamayı açmazsa widget ve bildirimle nazikçe hatırlatılır.',
    unit: 'day',
    default: 3,
    min: 1,
    max: 30,
    scopes: PROCESS_SCOPES,
  },
  'reminders.program_new_week': {
    type: 'boolean',
    category: 'reminders',
    group: 'Programlar',
    label: 'Yeni hafta açılınca haber ver',
    description: 'Programda yeni hafta açıldığında danışana kısa bir bildirim gider.',
    unit: 'none',
    default: true,
    scopes: PROCESS_SCOPES,
  },
  'reminders.program_time': {
    type: 'time',
    category: 'reminders',
    group: 'Programlar',
    label: 'Program hatırlatma saati',
    description: 'Yeni hafta ve hareketsizlik hatırlatmalarının gönderildiği saat.',
    unit: 'none',
    default: '19:00',
    scopes: PROCESS_SCOPES,
  },
  ...reminderDefaults('exercise', 'Egzersizler', 'daily', 1, '20:00'),
  ...reminderDefaults('form', 'Formlar / ödevler', 'after_session', 2, '18:00'),
  ...reminderDefaults('assessment', 'Ölçekler', 'after_session', 1, '18:00'),
  'notifications.quiet_start': {
    type: 'time',
    category: 'notifications',
    label: 'Sessiz saatler başlangıcı',
    description: 'Bu saatten sonra danışana bildirim gönderilmez (seans hatırlatmaları hariç).',
    unit: 'none',
    default: '22:00',
    scopes: ['project', 'workspace', 'global'],
  },
  'notifications.quiet_end': {
    type: 'time',
    category: 'notifications',
    label: 'Sessiz saatler bitişi',
    description:
      'Bu saatten önce bildirim gönderilmez; bekleyenler bu saatte tek bildirimde birleşir.',
    unit: 'none',
    default: '08:00',
    scopes: ['project', 'workspace', 'global'],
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
    scopes: ['project', 'workspace', 'global'],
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
    itemLabel: 'Hatırlatma',
    itemSuffix: 'önce',
    scopes: ['expert', 'project', 'workspace', 'global'],
  },
  'sessions.durations': {
    type: 'int_list',
    category: 'sessions',
    label: 'Görüşme süreleri',
    description: 'Uzmanın randevu verirken seçebileceği süreler (dakika).',
    unit: 'minute',
    default: [20, 30, 50],
    min: 10,
    max: 180,
    minItems: 1,
    maxItems: 6,
    itemLabel: 'Süre',
    scopes: ['expert', 'workspace', 'global'],
  },
  'sessions.video_enabled': {
    type: 'boolean',
    category: 'sessions',
    label: 'Uygulama içi görüntülü görüşme',
    description: 'Kapalıysa çevrim içi randevularda "Görüşmeye katıl" düğmesi çıkmaz.',
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'sessions.video_join_before_minutes': {
    type: 'int',
    category: 'sessions',
    label: 'Görüşmeye kaç dakika önce girilebilir',
    description: 'Randevu saatinden bu kadar önce "Görüşmeye katıl" düğmesi açılır.',
    unit: 'minute',
    default: 10,
    min: 0,
    max: 60,
    scopes: ['expert', 'workspace', 'global'],
  },
  'sessions.video_join_after_end_minutes': {
    type: 'int',
    category: 'sessions',
    label: 'Bitişten sonra girişe açık kalma',
    description: 'Görüşme süresi dolduktan sonra yeniden bağlanmak için tanınan süre.',
    unit: 'minute',
    default: 15,
    min: 0,
    max: 120,
    scopes: ['workspace', 'global'],
  },
  'sessions.video_max_quality': {
    type: 'enum',
    category: 'sessions',
    label: 'En yüksek görüntü kalitesi',
    description: 'Düşük kalite internet ve sunucu kullanımını azaltır.',
    unit: 'none',
    default: '720p',
    options: ['360p', '540p', '720p'],
    scopes: ['workspace', 'global'],
  },
  'sessions.video_desktop_code_minutes': {
    type: 'int',
    category: 'sessions',
    label: 'Bilgisayardan katılma kodunun geçerlilik süresi',
    description:
      'Danışan telefondaki kısa kodu bilgisayarda bu süre içinde yazmalı. Kod tek kullanımlıktır.',
    unit: 'minute',
    default: 10,
    min: 3,
    max: 30,
    scopes: ['workspace', 'global'],
  },
  'sessions.video_external_allowed': {
    type: 'boolean',
    category: 'sessions',
    label: 'Uzmanlar kendi görüşme bağlantısını (Zoom, Meet, Teams) kullanabilsin',
    description:
      "Açıksa uzman Profilim'de kendi bağlantısını seçebilir. O görüşmelerde veri ilgili şirketin sunucularından geçer.",
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'sessions.video_external_domains': {
    type: 'text',
    category: 'sessions',
    label: 'İzin verilen görüşme adresleri',
    description: 'Virgülle ayrılmış alan adları; alt alanları da kabul edilir.',
    unit: 'none',
    default: 'zoom.us, zoom.com, meet.google.com, teams.microsoft.com, teams.live.com',
    maxLength: 500,
    scopes: ['workspace', 'global'],
  },
  'sessions.voice_notes_enabled': {
    type: 'boolean',
    category: 'sessions',
    label: 'Uzmanlar görüşme sonrası sesli not alabilsin',
    description:
      'Uzmanın kendi anlatımı; görüşmenin kendisi kaydedilmez. Kayıt kapalı depoda durur, yalnız notu alan uzman dinler.',
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'sessions.voice_note_max_minutes': {
    type: 'int',
    category: 'sessions',
    label: 'Sesli notun en uzun süresi',
    description: 'Süre dolunca kayıt kendiliğinden durur.',
    unit: 'minute',
    default: 5,
    min: 1,
    max: 15,
    scopes: ['workspace', 'global'],
  },
  'sessions.voice_notes_per_session': {
    type: 'int',
    category: 'sessions',
    label: 'Bir görüşmeye en fazla kaç sesli not eklenebilir',
    description:
      'Uzman aklına geldikçe kısa kısa ekleyebilir; her biri ayrı dinlenir ya da silinir.',
    unit: 'count',
    default: 5,
    min: 1,
    max: 20,
    scopes: ['workspace', 'global'],
  },
  'sessions.voice_note_kbps': {
    type: 'int',
    category: 'sessions',
    label: 'Sesli not kalitesi (kbit/sn)',
    description: 'Düşük değer depolamayı azaltır; konuşma için 24-32 yeterlidir.',
    unit: 'none',
    default: 32,
    min: 16,
    max: 48,
    scopes: ['workspace', 'global'],
  },
  'sessions.client_change_min_hours': {
    type: 'int',
    category: 'sessions',
    label: 'Danışan en geç kaç saat önce erteleyebilir / iptal edebilir',
    description: '0 = sınır yok. Süre geçince danışan uzmanına mesaj yazabilir.',
    unit: 'none',
    default: 0,
    min: 0,
    max: 168,
    scopes: ['workspace', 'global'],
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
    scopes: ['expert', 'workspace', 'global'],
  },
  'rooms.buffer_minutes': {
    type: 'int',
    category: 'sessions',
    group: 'Görüşme odaları',
    label: 'Oda için seanslar arası boşluk',
    description: 'Aynı odada iki görüşme arasında boş kalacak süre (temizlik, hazırlık).',
    unit: 'minute',
    default: 10,
    min: 0,
    max: 60,
    scopes: ['workspace', 'global'],
  },
  'intake.mode': {
    type: 'enum',
    category: 'sessions',
    group: 'İlk görüşme öncesi bilgi formu',
    label: 'İlk randevu verildiğinde',
    description:
      'Danışanın bu uzmanla ilk randevusunda bilgi formu gönderilsin mi? "Sor" seçiliyse pencere açılır.',
    unit: 'none',
    default: 'ask',
    options: ['ask', 'auto', 'off'],
    optionLabels: { ask: 'Her seferinde sor', auto: 'Kendiliğinden gönder', off: 'Kapalı' },
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.client_mode': {
    type: 'enum',
    category: 'sessions',
    group: 'Danışanın randevu alması',
    label: 'Danışanlar uygulamadan randevu alabilsin',
    description: 'Danışan yalnız uzmanın uygun ve boş saatlerini görür.',
    unit: 'none',
    default: 'approval',
    options: ['approval', 'direct', 'off'],
    optionLabels: { approval: 'Onayımla', direct: 'Doğrudan', off: 'Kapalı' },
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.client_min_hours': {
    type: 'int',
    category: 'sessions',
    group: 'Danışanın randevu alması',
    label: 'En az kaç saat önceden',
    description: 'Son dakika randevusunu önler.',
    unit: 'none',
    default: 24,
    min: 0,
    max: 168,
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.client_max_days': {
    type: 'int',
    category: 'sessions',
    group: 'Danışanın randevu alması',
    label: 'En çok kaç gün sonrasına',
    description: 'Danışan bundan uzak bir tarih seçemez.',
    unit: 'day',
    default: 30,
    min: 1,
    max: 180,
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.client_max_open': {
    type: 'int',
    category: 'sessions',
    group: 'Danışanın randevu alması',
    label: 'Aynı anda en çok kaç bekleyen ya da yaklaşan randevu',
    description:
      'Danışanın bu uzmanla bekleyen istekleri ve yaklaşan randevuları birlikte sayılır.',
    unit: 'count',
    default: 1,
    min: 1,
    max: 5,
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.request_hours': {
    type: 'int',
    category: 'sessions',
    group: 'Danışanın randevu alması',
    label: 'İstek kaç saat bekler',
    description: 'Bu sürede yanıtlanmayan istek düşer ve saat yeniden açılır.',
    unit: 'none',
    default: 24,
    min: 1,
    max: 168,
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.public_enabled': {
    type: 'boolean',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'Herkese açık randevu sayfası açık',
    description:
      'Açıkken kliniğin sitesinden ya da bağlantıdan gelen kişi boş saat seçip istek gönderir; istek onaylanınca danışan kaydı açılır.',
    unit: 'none',
    default: false,
    scopes: ['workspace', 'global'],
  },
  'booking.public_listed': {
    type: 'boolean',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'Randevu sayfasında görüneyim',
    description: 'Kapalıysa uzman herkese açık sayfada listelenmez.',
    unit: 'none',
    default: true,
    scopes: ['expert', 'workspace', 'global'],
  },
  'booking.public_days': {
    type: 'int',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'En çok kaç gün sonrası seçilebilir',
    description: 'Sayfada bu kadar gün ilerisinin boş saatleri görünür.',
    unit: 'day',
    default: 30,
    min: 1,
    max: 90,
    scopes: ['workspace', 'global'],
  },
  'booking.public_min_hours': {
    type: 'int',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'En az kaç saat önceden',
    description: 'Ekibin isteği görüp yanıtlayacak zamanı olsun.',
    unit: 'none',
    default: 24,
    min: 1,
    max: 168,
    scopes: ['workspace', 'global'],
  },
  'booking.public_daily_cap': {
    type: 'int',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'Günde en çok kaç istek alınsın',
    description: 'Sahte başvurulara karşı üst sınır; dolunca sayfa ertesi güne kadar istek almaz.',
    unit: 'none',
    default: 50,
    min: 1,
    max: 1000,
    scopes: ['workspace', 'global'],
  },
  'booking.public_keep_days': {
    type: 'int',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'Onaylanmayan isteklerin bilgileri kaç gün saklansın',
    description: 'Süre dolunca reddedilen ya da süresi geçen isteklerin ad ve telefonu silinir.',
    unit: 'day',
    default: 30,
    min: 1,
    max: 365,
    scopes: ['workspace', 'global'],
  },
  'booking.public_captcha': {
    type: 'boolean',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'Bot doğrulaması zorunlu (Turnstile)',
    description:
      'Açıkken randevu sayfası isteği yalnız Cloudflare Turnstile doğrulamasından geçince alınır. Turnstile anahtarları kurulmadan açmayın.',
    unit: 'none',
    default: false,
    scopes: ['global'],
  },
  'booking.embed_sites': {
    type: 'text',
    category: 'sessions',
    group: 'Web sitesinden randevu',
    label: 'Sayfanın gömülebileceği siteler',
    description:
      'Virgülle ayırın (ör. klinigim.com, www.klinigim.com). Boşsa sayfa yalnız bağlantıyla açılır, başka siteye gömülemez.',
    unit: 'none',
    default: '',
    maxLength: 1000,
    allowEmpty: true,
    scopes: ['workspace', 'global'],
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
    scopes: PROCESS_SCOPES,
  },
  'sessions.offers_intake': {
    type: 'boolean',
    category: 'sessions',
    label: 'Ön görüşme sunuluyor',
    description:
      'Açıksa danışan önce ön görüşme alır. Kapalıysa doğrudan randevu alır. Uzman kendisi için ayrıca seçebilir.',
    unit: 'none',
    default: true,
    scopes: ['expert', 'workspace', 'global'],
  },
  'sessions.intake_minutes': {
    type: 'int',
    category: 'sessions',
    label: 'Ön görüşme süresi',
    description: 'Ön görüşmenin dakika cinsinden süresi.',
    unit: 'minute',
    default: 20,
    min: 10,
    max: 90,
    scopes: ['expert', 'workspace', 'global'],
  },
  'sessions.intake_is_free': {
    type: 'boolean',
    category: 'sessions',
    label: 'Ön görüşme ücretsiz',
    description: 'Kapalıysa ön görüşme fiyat listesindeki "Ön görüşme" ücretine tabidir.',
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'assessments.overdue_days': {
    type: 'int',
    category: 'assessments',
    label: 'Ölçek kaç gün gecikince uzmana gösterilsin',
    description:
      'Tekrarlı ya da tek seferlik bir ölçeğin günü geldikten bu kadar gün sonra hâlâ doldurulmadıysa uzmanın "İlgilenmen gerekenler" listesinde görünür.',
    unit: 'day',
    default: 3,
    min: 1,
    max: 30,
    scopes: ['expert', 'workspace', 'global'],
  },
  'assessments.show_scores_to_client': {
    type: 'boolean',
    category: 'assessments',
    label: 'Puanı danışana göster (varsayılan)',
    description:
      'Yeni ölçek atamalarında danışanın puanını ve yorum etiketini görüp görmeyeceği. Uzman her atamada ayrıca değiştirebilir. Kapalıyken danışan yalnız "Tamamlandı" görür.',
    unit: 'none',
    default: false,
    scopes: ['expert', 'workspace', 'global'],
  },
  'team.expert_locked': {
    type: 'enum_list',
    category: 'team',
    label: 'Uzmanların değiştiremeyeceği ayarlar',
    description:
      'Burada seçilen ayarlarda uzmanın kendi değeri yok sayılır, kurumun değeri geçerli olur. Ayarlar sayfasında her ayarın yanındaki "Uzmanlar değiştirebilir" anahtarıyla yönetilir.',
    unit: 'none',
    default: [],
    options: EXPERT_EDITABLE_KEYS,
    minItems: 0,
    maxItems: EXPERT_EDITABLE_KEYS.length,
    scopes: ['workspace', 'global'],
  },
  'team.invite_valid_days': {
    type: 'int',
    category: 'team',
    label: 'Davet kodu geçerlilik süresi',
    description:
      'Yeni oluşturulan davet kodunun kaç gün geçerli olacağı (kod oluşturulurken değiştirilebilir).',
    unit: 'day',
    default: 14,
    min: 1,
    max: 365,
    scopes: ['workspace', 'global'],
  },
  // Yapay zekâ ayarlarının bedelini platform öder: yalnız genel kapsam
  // (veritabanı da `ai.*` anahtarlarını klinik kapsamında reddeder).
  'ai.import_model': {
    type: 'enum',
    category: 'ai',
    label: 'Word içe aktarma modeli',
    description:
      'Ölçek belgesini taslağa çeviren Claude modeli. Opus en isabetlisi (belge başına yaklaşık 2–20 sent), Sonnet yarı fiyatına, Haiku çok ucuz ama karmaşık puanlamada daha çok elle düzeltme gerektirir.',
    unit: 'none',
    default: 'claude-opus-5-5',
    options: AI_MODELS,
    scopes: ['global'],
  },
  'ai.import_monthly_limit': {
    type: 'int',
    category: 'ai',
    label: 'Klinik başına aylık içe aktarma hakkı',
    description:
      'Bir çalışma alanının ayda kaç belgeyi yapay zekâyla taslağa çevirebileceği. Başarısız denemeler sayılmaz. 0 = özellik kapalı.',
    unit: 'count',
    default: 20,
    min: 0,
    max: 1000,
    scopes: ['global'],
  },
  'ai.import_max_chars': {
    type: 'int',
    category: 'ai',
    label: 'İçe aktarılacak belgenin en fazla uzunluğu',
    description:
      'Karakter sayısı. Maliyeti sınırlar: ölçek belgeleri genelde 2.000–15.000 karakterdir.',
    unit: 'count',
    default: 60000,
    min: 2000,
    max: 200000,
    scopes: ['global'],
  },
  // Medya sınırlarının bedelini (depolama) platform öder: yalnız genel kapsam
  // (veritabanı da `media.*` anahtarlarını klinik kapsamında reddeder).
  'media.max_image_mb': {
    type: 'int',
    category: 'media',
    label: 'Resim başına en fazla boyut (MB)',
    description:
      'Resimler yüklenmeden önce tarayıcıda küçültülür; bu sınır küçültmeden sonraki boyut içindir.',
    unit: 'count',
    default: 10,
    min: 1,
    max: 50,
    scopes: ['global'],
  },
  'media.max_video_mb': {
    type: 'int',
    category: 'media',
    label: 'Video başına en fazla boyut (MB)',
    description:
      'MP4 dosyası. 720p, 10 dakikalık bir video genelde 60–150 MB olur. YouTube/Vimeo bağlantısı sınırsızdır.',
    unit: 'count',
    default: 300,
    min: 10,
    max: 2000,
    scopes: ['global'],
  },
  'media.max_audio_mb': {
    type: 'int',
    category: 'media',
    label: 'Ses dosyası başına en fazla boyut (MB)',
    description: 'MP3 ya da M4A.',
    unit: 'count',
    default: 50,
    min: 1,
    max: 500,
    scopes: ['global'],
  },
  'media.workspace_quota_mb': {
    type: 'int',
    category: 'media',
    label: 'Çalışma alanı başına toplam medya alanı (MB)',
    description:
      'Bir kliniğin yükleyebileceği toplam dosya boyutu. Depolama maliyetini sınırlar (Cloudflare R2: GB başına ayda yaklaşık 0,02 $).',
    unit: 'count',
    default: 2000,
    min: 0,
    max: 1000000,
    scopes: ['global'],
  },
  'enrollment.calendar_every_days': {
    type: 'int',
    category: 'enrollment',
    label: 'Takvime göre açılan programlarda hafta aralığı',
    description:
      'Seanstan bağımsız programlarda yeni haftanın kaç günde bir açılacağı (yeni programda önerilen değer; programda değiştirilebilir).',
    unit: 'day',
    default: 7,
    min: 1,
    max: 30,
    scopes: ['workspace', 'global'],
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
    scopes: PROCESS_SCOPES,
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
    scopes: PROCESS_SCOPES,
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
  'messages.enabled': {
    type: 'boolean',
    category: 'client_app',
    label: 'Mesajlar açık',
    description: 'Danışan ile uzmanı arasında yazılı mesajlaşma.',
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'messages.client_can_write': {
    type: 'boolean',
    category: 'client_app',
    label: 'Danışan mesaj yazabilir',
    description: 'Kapalıysa yalnız uzman yazar, danışan okur.',
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'messages.expert_open': {
    type: 'boolean',
    category: 'client_app',
    label: 'Danışanlarım bana mesaj yazabilsin',
    description:
      'Uzman kendisi açıp kapatır. Kapalıyken iletişim yalnız randevu erteleme ve iptal notuyla olur.',
    unit: 'none',
    default: false,
    scopes: ['expert', 'workspace', 'global'],
  },
  'client_app.mood_enabled': {
    type: 'boolean',
    category: 'client_app',
    label: '"Duygu Kartları" (ana ekran)',
    description:
      'Danışanın ana ekranında Duygu Kartları gösterilsin mi? Kapalıyken danışan duygu notu yazamaz.',
    unit: 'none',
    default: true,
    scopes: ['workspace', 'global'],
  },
  'privacy.consent_kinds': {
    type: 'enum_list',
    category: 'privacy',
    group: 'Onaylar',
    label: 'Danışandan istenen onaylar',
    description:
      'Danışan uygulamayı kullanmadan önce bu metinleri okuyup onaylar. Metin değişince yeniden sorulur.',
    unit: 'none',
    default: ['kvkk', 'informed', 'telehealth'],
    options: ['kvkk', 'informed', 'telehealth'],
    optionLabels: {
      kvkk: 'KVKK aydınlatma metni',
      informed: 'Bilgilendirilmiş onam',
      telehealth: 'Uzaktan görüşme onayı',
    },
    minItems: 1,
    maxItems: 3,
    scopes: ['workspace', 'global'],
  },
  'privacy.blocking_consents': {
    type: 'enum_list',
    category: 'privacy',
    group: 'Onaylar',
    label: 'Onaylanmadan uygulamanın açılmadığı metinler',
    description:
      'Bu metinler onaylanmadan danışan uygulamayı kullanamaz (Acil düğmesi, verilerimi indir ve hesabımı sil her zaman açıktır). Listede olmayan uzaktan görüşme onayı yalnız görüntülü görüşmeyi kapatır.',
    unit: 'none',
    default: ['kvkk', 'informed'],
    options: ['kvkk', 'informed', 'telehealth'],
    optionLabels: {
      kvkk: 'KVKK aydınlatma metni',
      informed: 'Bilgilendirilmiş onam',
      telehealth: 'Uzaktan görüşme onayı',
    },
    minItems: 0,
    maxItems: 3,
    scopes: ['workspace', 'global'],
  },
  'calendar.series_max': {
    type: 'int',
    category: 'sessions',
    group: 'Takvim',
    label: 'Tekrarlayan randevuda en çok kaç görüşme',
    description:
      'Haftalık ya da iki haftada bir verilen seride tek seferde oluşturulabilecek randevu sayısı.',
    unit: 'count',
    default: 12,
    min: 2,
    max: 52,
    scopes: ['workspace', 'global'],
  },
  'calendar.reminder_template': {
    type: 'text',
    category: 'sessions',
    group: 'Takvim',
    label: 'WhatsApp hatırlatma metni',
    description:
      'Randevu kartındaki "WhatsApp ile hatırlat" düğmesi bu metni hazırlar. Kullanılabilen alanlar: {ad} (danışanın adı), {klinik}, {gun}, {saat}.',
    unit: 'none',
    default: 'Merhaba {ad}, {klinik} randevunuzu hatırlatırız: {gun}, saat {saat}. Görüşmek üzere.',
    maxLength: 500,
    scopes: ['workspace', 'global'],
  },
  'payments.tracking_enabled': {
    type: 'boolean',
    category: 'payments',
    label: 'Ödeme takibi',
    description:
      'Açılınca randevu kartında tutar ve "ödendi / bekliyor" işareti görünür; raporlarda gelir hesaplanır. Ödeme uygulama üzerinden alınmaz.',
    unit: 'none',
    default: false,
    scopes: ['workspace', 'global'],
  },
  'reports.min_group': {
    type: 'int',
    category: 'assessments',
    group: 'Raporlar',
    label: 'Anonim ölçek raporunda en az danışan sayısı',
    description:
      'Bir ölçeği bu sayıdan az danışan doldurduysa raporda sonuçlar gizlenir (kişiler tahmin edilemesin diye). En az 3.',
    unit: 'count',
    default: 5,
    min: 3,
    max: 50,
    scopes: ['workspace', 'global'],
  },
  'clients.invite_template': {
    type: 'text',
    category: 'enrollment',
    group: 'Danışan daveti',
    label: 'WhatsApp davet metni',
    description:
      'Ad ve telefonla kaydedilen danışana gönderilen metin. Kullanılabilen alanlar: {ad}, {klinik}, {kod} (kişiye özel davet kodu).',
    unit: 'none',
    default:
      'Merhaba {ad}, {klinik} sizi uygulamaya davet ediyor. Uygulamayı açıp "Davet kodum var" adımında bu kodu girin: {kod}',
    maxLength: 500,
    scopes: ['workspace', 'global'],
  },
  'clients.invite_days': {
    type: 'int',
    category: 'enrollment',
    group: 'Danışan daveti',
    label: 'Kişiye özel davet kodu kaç gün geçerli',
    description: 'Süre dolarsa "Daveti gönder" yeni bir kod üretir; kayıt ve randevular kaybolmaz.',
    unit: 'day',
    default: 30,
    min: 1,
    max: 90,
    scopes: ['workspace', 'global'],
  },
  'privacy.retention_years': {
    type: 'int',
    category: 'privacy',
    group: 'Saklama ve silme',
    label: 'Silinen hesabın klinik kayıtlarının saklanma süresi (yıl)',
    description:
      'Hesabını silen danışanın randevu, ölçek ve not kayıtları bu süre dolunca tamamen silinir. 0 = kendiliğinden silinmez (süreyi avukatınıza sorun).',
    unit: 'count',
    default: 0,
    min: 0,
    max: 30,
    scopes: ['workspace', 'global'],
  },
  'privacy.deletion_grace_days': {
    type: 'int',
    category: 'privacy',
    group: 'Saklama ve silme',
    label: 'Hesap silmede vazgeçme süresi',
    description:
      'Silme talebinden sonra hesabın kapanmasına kadar geçen süre; bu sürede vazgeçilebilir.',
    unit: 'day',
    default: 14,
    min: 0,
    max: 60,
    scopes: ['global'],
  },
  'security.staff_mfa_required': {
    type: 'boolean',
    category: 'privacy',
    group: 'Giriş güvenliği',
    label: 'Personel için iki adımlı giriş zorunlu',
    description:
      'Açıksa uzman, yönetici ve sekreterler panele girmeden önce doğrulama uygulamasını kurmak zorundadır.',
    unit: 'none',
    default: false,
    scopes: ['workspace', 'global'],
  },
  'client_app.moods': {
    type: 'enum_list',
    category: 'client_app',
    label: 'Gösterilecek duygular',
    description: 'Ana ekranda ve widgetta bu sırayla görünür.',
    unit: 'none',
    default: ['happy', 'angry', 'sad', 'anxious'],
    options: MOOD_KEYS,
    optionLabels: Object.fromEntries(
      MOOD_KEYS.map((k) => [k, `${MOOD_CATALOG[k].emoji} ${MOOD_CATALOG[k].label}`]),
    ),
    minItems: 2,
    maxItems: 5,
    scopes: ['workspace', 'global'],
  },
  'client_app.mood_prompt': {
    type: 'text',
    category: 'client_app',
    label: 'Duygu yazma alanındaki açıklama',
    description: 'Danışan bir duyguya dokununca yazma alanının üstünde görünen metin.',
    unit: 'none',
    default:
      'Lütfen neler olup bittiğini, içinizde neler olduğunu buraya istediğiniz kadar yazın. Bunlara uzmanla görüşmenizden önce göz atmanız, seansınızı daha nitelikli hale getirebilir.',
    maxLength: 400,
    scopes: ['workspace', 'global'],
  },
  'client_app.mood_share_default': {
    type: 'boolean',
    category: 'client_app',
    label: '"Uzmanımla paylaş" başlangıçta açık',
    description: 'Kapalıyken danışan her not için paylaşımı kendisi açar (önerilen).',
    unit: 'none',
    default: false,
    scopes: ['workspace', 'global'],
  },
} as const satisfies Record<string, SettingDef>;

export type SettingKey = keyof typeof SETTINGS;

type ValueOf<D> = D extends { type: 'int' }
  ? number
  : D extends { type: 'boolean' }
    ? boolean
    : D extends { type: 'enum'; options: readonly (infer O)[] }
      ? O
      : D extends { type: 'time' }
        ? string
        : D extends { type: 'text' }
          ? string
          : D extends { type: 'enum_list' }
            ? readonly string[]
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
    case 'time':
      return z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
    case 'text':
      return z
        .string()
        .trim()
        .min(def.allowEmpty ? 0 : 1)
        .max(def.maxLength);
    case 'enum_list':
      return z
        .array(z.enum(def.options as [string, ...string[]]))
        .min(def.minItems)
        .max(def.maxItems)
        .refine((a) => new Set(a).size === a.length, 'Aynı seçenek iki kez seçilemez');
    case 'int_list':
      return z
        .array(z.number().int().min(def.min).max(def.max))
        .min(def.minItems ?? 0)
        .max(def.maxItems)
        .refine((a) => new Set(a).size === a.length, 'Aynı değer iki kez girilemez');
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
