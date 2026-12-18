/**
 * Ayar ekranının saf mantığı (test edilebilir, React'ten bağımsız).
 * Ekran tamamen ortak kayıt defterinden üretilir: yeni ayar = yeni satır.
 */
import { type SettingDef, settingSchema } from '@imustro/shared';

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

export function toInput(def: SettingDef, value: unknown): string {
  if (def.type === 'int_list') return (value as readonly number[]).join(', ');
  if (def.type === 'enum_list') return (value as readonly string[]).join(',');
  return String(value);
}

export function parseInput(def: SettingDef, raw: string): ParseResult {
  const text = def.type === 'text' ? raw : raw.trim();
  let value: unknown;
  switch (def.type) {
    case 'int':
      if (!/^-?\d+$/.test(text)) return { ok: false, error: 'Tam sayı girin' };
      value = Number(text);
      break;
    case 'boolean':
      value = text === 'true';
      break;
    case 'enum':
    case 'time':
    case 'text':
      value = text;
      break;
    case 'enum_list':
      value = text === '' ? [] : text.split(',');
      break;
    case 'int_list': {
      const parts = text === '' ? [] : text.split(/[,\s]+/).filter(Boolean);
      if (parts.some((p) => !/^\d+$/.test(p)))
        return { ok: false, error: 'Her satıra bir tam sayı girin' };
      const nums = parts.map(Number);
      if (new Set(nums).size !== nums.length)
        return { ok: false, error: 'Aynı değer iki kez girilmiş' };
      if (nums.length < (def.minItems ?? 0))
        return { ok: false, error: `En az ${def.minItems} değer olmalı` };
      if (nums.length > def.maxItems)
        return { ok: false, error: `En fazla ${def.maxItems} değer girilebilir` };
      value = nums;
      break;
    }
  }
  const r = settingSchema(def).safeParse(value);
  if (!r.success) {
    if (def.type === 'int')
      return { ok: false, error: `${def.min} ile ${def.max} arasında olmalı` };
    if (def.type === 'int_list') {
      const u = listUnits(def);
      return {
        ok: false,
        error: `Her değer ${formatAmount(def.min, u)} ile ${formatAmount(def.max, u)} arasında olmalı`,
      };
    }
    if (def.type === 'time') return { ok: false, error: 'Saat SS:DD biçiminde olmalı' };
    if (def.type === 'text')
      return { ok: false, error: `Boş olamaz, en fazla ${def.maxLength} karakter` };
    if (def.type === 'enum_list')
      return { ok: false, error: `${def.minItems} ile ${def.maxItems} arasında seçim yapın` };
    return { ok: false, error: 'Geçersiz değer' };
  }
  return { ok: true, value: r.data };
}

const UNIT_LABEL: Record<SettingDef['unit'], string> = {
  day: 'gün',
  minute: 'dakika',
  week: 'hafta',
  count: 'adet',
  none: '',
};
export const unitLabel = (def: SettingDef): string => UNIT_LABEL[def.unit];

export const CATEGORY_LABEL: Record<SettingDef['category'], string> = {
  reminders: 'Hatırlatmalar',
  notifications: 'Bildirimler',
  sessions: 'Seanslar',
  enrollment: 'Program ve kayıt',
  payments: 'Ödemeler',
  assessments: 'Ölçme araçları',
  team: 'Ekip ve davetler',
  ai: 'Yapay zekâ',
  media: 'Medya dosyaları',
  client_app: 'Danışan uygulaması',
  privacy: 'Gizlilik ve güvenlik',
};

// ── Sayı listesi (int_list) satır düzenleyicisi ─────────────────────────────
// Kayıt biçimi değişmez (ör. dakika dizisi [1440, 15]); ekranda her değer ayrı
// satır, dakika ayarlarında okunur birimle (1440 → "24 saat").

export interface ListUnit {
  mult: number;
  label: string;
}
export interface ListRow {
  n: string;
  mult: number;
}

/** Seçilebilir birimler; ayarın üst sınırını aşan birim (ör. süre için gün) gösterilmez. */
export function listUnits(def: Extract<SettingDef, { type: 'int_list' }>): ListUnit[] {
  if (def.unit !== 'minute') return [{ mult: 1, label: unitLabel(def) }];
  return [
    { mult: 1, label: 'dakika' },
    { mult: 60, label: 'saat' },
    { mult: 1440, label: 'gün' },
  ].filter((u) => u.mult === 1 || u.mult <= def.max);
}

/**
 * Değeri tam bölen en büyük birim; ama 1 gün "24 saat" olarak gösterilir
 * (insanlar öyle söyler). 2880 → 2 gün, 1440 → 24 saat, 90 → 90 dakika.
 */
function pickUnit(v: number, units: readonly ListUnit[]): ListUnit {
  const fit = [...units].reverse().find((x) => v % x.mult === 0 && (x.mult !== 1440 || v >= 2880));
  return fit ?? units[0] ?? { mult: 1, label: '' };
}

export function toRows(def: Extract<SettingDef, { type: 'int_list' }>, values: readonly number[]) {
  const units = listUnits(def);
  return values.map((v): ListRow => {
    const u = pickUnit(v, units);
    return { n: String(v / u.mult), mult: u.mult };
  });
}

/** Satırları parseInput'un anladığı metne çevirir; boş/hatalı satır hata verdirir. */
export function rowsToInput(rows: readonly ListRow[]): string {
  return rows
    .map((r) => (/^\d+$/.test(r.n.trim()) ? String(Number(r.n) * r.mult) : '?'))
    .join(', ');
}

export function formatAmount(v: number, units: readonly ListUnit[]): string {
  const u = pickUnit(v, units);
  return `${v / u.mult}${u.label ? ` ${u.label}` : ''}`;
}

/** Bir ayar değerinin okunur hâli (ör. "Kliniğin ayarı: 24 saat, 15 dakika önce"). */
export function formatSetting(def: SettingDef, value: unknown): string {
  switch (def.type) {
    case 'boolean':
      return value ? 'Açık' : 'Kapalı';
    case 'enum':
      return def.optionLabels?.[String(value)] ?? String(value);
    case 'int_list': {
      const u = listUnits(def);
      const list = (value as readonly number[]).map((v) => formatAmount(v, u));
      return list.length
        ? list.join(', ') + (def.itemSuffix ? ` ${def.itemSuffix}` : '')
        : 'Hiç yok';
    }
    case 'enum_list':
      return (value as readonly string[]).map((v) => def.optionLabels?.[v] ?? v).join(', ');
    case 'int': {
      const unit = unitLabel(def);
      return unit ? `${value} ${unit}` : String(value);
    }
    default:
      return String(value);
  }
}
