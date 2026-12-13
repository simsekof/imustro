/**
 * Ayar çözümleyici: veritabanından gelen tarihli, kapsamlı kayıtlardan
 * belirli bir an ve bağlam için geçerli değeri seçer.
 *
 * Öncelik: proje > program > uzman > çalışma alanı (klinik) > seans türü (track) > genel
 * > kayıt defteri varsayılanı.
 * Aynı kapsamda birden çok kayıt geçerliyse en son başlayan kazanır.
 *
 * Aynı fonksiyon hem uygulamada hem veritabanı tarafındaki TypeScript
 * fonksiyonlarında kullanılır; kural tek yerde yaşar.
 */
import {
  SETTING_SCOPES,
  SETTINGS,
  type SettingDef,
  type SettingKey,
  type SettingScope,
  type SettingValue,
  settingSchema,
} from './registry.js';

/** `settings` tablosunun bir satırı (veritabanı şekli). */
export interface SettingRecord {
  key: string;
  scope: SettingScope;
  /** `global` için null; diğerlerinde ilgili proje / program / uzman / çalışma alanı / track kimliği. */
  scopeId: string | null;
  value: unknown;
  /** ISO tarih-saat, dahil. */
  validFrom: string;
  /** ISO tarih-saat, hariç. Boşsa süresiz. */
  validTo?: string | null;
}

export interface SettingContext {
  at: Date;
  projectId?: string | null;
  programId?: string | null;
  expertId?: string | null;
  workspaceId?: string | null;
  trackId?: string | null;
}

export type SettingSource = SettingScope | 'default';

export interface Resolved<K extends SettingKey> {
  value: SettingValue<K>;
  source: SettingSource;
}

function scopeIdFor(scope: SettingScope, ctx: SettingContext): string | null | undefined {
  switch (scope) {
    case 'project':
      return ctx.projectId;
    case 'program':
      return ctx.programId;
    case 'expert':
      return ctx.expertId;
    case 'workspace':
      return ctx.workspaceId;
    case 'track':
      return ctx.trackId;
    case 'global':
      return null;
  }
}

function isActive(r: SettingRecord, at: number): boolean {
  const from = Date.parse(r.validFrom);
  const to = r.validTo ? Date.parse(r.validTo) : Number.POSITIVE_INFINITY;
  return from <= at && at < to;
}

export function resolveSetting<K extends SettingKey>(
  key: K,
  records: readonly SettingRecord[],
  ctx: SettingContext,
): Resolved<K> {
  const def: SettingDef = SETTINGS[key];
  const schema = settingSchema(def);
  const at = ctx.at.getTime();

  // Kayıt defterinin izin verdiği kapsamlar, darından genişine (SETTING_SCOPES sırası).
  const allowed: readonly SettingScope[] = def.scopes;
  for (const scope of SETTING_SCOPES) {
    if (!allowed.includes(scope)) continue;
    const wantedId = scopeIdFor(scope, ctx);
    if (scope !== 'global' && !wantedId) continue;

    let best: SettingRecord | undefined;
    for (const r of records) {
      if (r.key !== key || r.scope !== scope) continue;
      if (scope !== 'global' && r.scopeId !== wantedId) continue;
      if (!isActive(r, at)) continue;
      if (!schema.safeParse(r.value).success) continue; // bozuk değer: bir üst kapsama düş
      if (!best || Date.parse(r.validFrom) > Date.parse(best.validFrom)) best = r;
    }
    if (best) return { value: best.value as SettingValue<K>, source: scope };
  }
  return { value: def.default as SettingValue<K>, source: 'default' };
}

/** Bir bağlam için tüm ayarları tek seferde çözer (ör. bir danışanın günlük işi için). */
export function resolveAll(
  records: readonly SettingRecord[],
  ctx: SettingContext,
): { [K in SettingKey]: SettingValue<K> } {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(SETTINGS) as SettingKey[]) {
    out[key] = resolveSetting(key, records, ctx).value;
  }
  return out as { [K in SettingKey]: SettingValue<K> };
}
