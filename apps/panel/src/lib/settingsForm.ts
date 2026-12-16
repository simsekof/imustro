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
        return { ok: false, error: 'Virgülle ayrılmış tam sayılar girin' };
      value = parts.map(Number);
      break;
    }
  }
  const r = settingSchema(def).safeParse(value);
  if (!r.success) {
    if (def.type === 'int' || def.type === 'int_list') {
      return { ok: false, error: `${def.min} ile ${def.max} arasında olmalı` };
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
};
