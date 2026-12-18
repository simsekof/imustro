/**
 * Ayar çözümleyici: veritabanından gelen tarihli, kapsamlı kayıtlardan
 * belirli bir an ve bağlam için geçerli değeri seçer.
 *
 * Öncelik: uzman (izinliyse ve kurum kilitlememişse) > proje > program > seans türü (track) > çalışma alanı (klinik)
 * > genel (platform) > kayıt defteri varsayılanı.
 * Kayıtlar tek bir çalışma alanına aittir; başka alanın kaydı asla eşleşmez.
 * Aynı kapsamda birden çok kayıt geçerliyse en son başlayan kazanır.
 *
 * Aynı fonksiyon hem uygulamada hem veritabanı tarafındaki TypeScript
 * fonksiyonlarında kullanılır; kural tek yerde yaşar.
 */
import {
  EXPERT_EDITABLE_KEYS,
  EXPERT_OWNED_KEYS,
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
  /** `global` için null; diğer kapsamlarda kaydın ait olduğu çalışma alanı. */
  workspaceId: string | null;
  /** expert: uzman kimliği; project / program / track: ilgili kimlik; workspace / global: null. */
  scopeId: string | null;
  value: unknown;
  /** ISO tarih-saat, dahil. */
  validFrom: string;
  /** ISO tarih-saat, hariç. Boşsa süresiz. */
  validTo?: string | null;
}

export interface SettingContext {
  at: Date;
  /** Hangi klinik / çalışma alanı için çözülüyor. Yoksa yalnız genel ayarlar. */
  workspaceId?: string | null;
  expertId?: string | null;
  projectId?: string | null;
  programId?: string | null;
  trackId?: string | null;
}

export type SettingSource = SettingScope | 'default';

export interface Resolved<K extends SettingKey> {
  value: SettingValue<K>;
  source: SettingSource;
}

function scopeIdFor(scope: SettingScope, ctx: SettingContext): string | null | undefined {
  switch (scope) {
    case 'expert':
      return ctx.expertId;
    case 'project':
      return ctx.projectId;
    case 'program':
      return ctx.programId;
    case 'track':
      return ctx.trackId;
    case 'workspace':
    case 'global':
      return null;
  }
}

function matches(r: SettingRecord, scope: SettingScope, ctx: SettingContext): boolean {
  if (r.scope !== scope) return false;
  if (scope === 'global') return r.workspaceId === null;
  if (!ctx.workspaceId || r.workspaceId !== ctx.workspaceId) return false;
  if (scope === 'workspace') return true;
  const wanted = scopeIdFor(scope, ctx);
  return !!wanted && r.scopeId === wanted;
}

function isActive(r: SettingRecord, at: number): boolean {
  const from = Date.parse(r.validFrom);
  const to = r.validTo ? Date.parse(r.validTo) : Number.POSITIVE_INFINITY;
  return from <= at && at < to;
}

const EDITABLE: ReadonlySet<string> = new Set(EXPERT_EDITABLE_KEYS);
const OWNED: ReadonlySet<string> = new Set(EXPERT_OWNED_KEYS);

/** En son başlayan geçerli kayıt (aynı kapsam içinde). */
function latest(
  records: readonly SettingRecord[],
  key: string,
  scope: 'global' | 'workspace',
  ctx: SettingContext,
): SettingRecord | undefined {
  const at = ctx.at.getTime();
  let best: SettingRecord | undefined;
  for (const r of records)
    if (r.key === key && matches(r, scope, ctx) && isActive(r, at))
      if (!best || Date.parse(r.validFrom) > Date.parse(best.validFrom)) best = r;
  return best;
}

/**
 * Kurum (klinik) ya da platform bu ayarı uzmanlara kilitlemiş mi?
 * Kilit iki düzeyde birleşir: platform kilidini klinik açamaz.
 * (SQL karşılığı: internal.expert_setting_locked.)
 */
export function expertLock(
  key: string,
  records: readonly SettingRecord[],
  ctx: SettingContext,
): { platform: boolean; clinic: boolean } {
  const has = (r: SettingRecord | undefined) =>
    !!r && Array.isArray(r.value) && (r.value as unknown[]).includes(key);
  return {
    platform: has(latest(records, 'team.expert_locked', 'global', ctx)),
    clinic: has(latest(records, 'team.expert_locked', 'workspace', ctx)),
  };
}

/** Uzmanın kendi değeri bu ayarda geçerli olabilir mi? (SQL: internal.expert_may_override.) */
export function expertMayOverride(
  key: string,
  records: readonly SettingRecord[],
  ctx: SettingContext,
): boolean {
  if (OWNED.has(key)) return true;
  if (!EDITABLE.has(key)) return false;
  const l = expertLock(key, records, ctx);
  return !l.platform && !l.clinic;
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
    // Uzmanın değeri yalnız izinli ve kilitsiz ayarlarda sayılır (kilitliyse silinmez, yok sayılır).
    if (scope === 'expert' && !expertMayOverride(key, records, ctx)) continue;
    let best: SettingRecord | undefined;
    for (const r of records) {
      if (r.key !== key || !matches(r, scope, ctx)) continue;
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
