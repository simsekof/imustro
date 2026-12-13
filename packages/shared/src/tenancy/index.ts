/**
 * Çok kiracılı yapı: çalışma alanı (klinik ya da tek başına çalışan uzman),
 * içindeki roller ve marka ayarları.
 *
 * Asıl ayrım veritabanında (RLS) yapılır; buradaki tanımlar panel ve
 * uygulamanın aynı kuralları göstermesi ve formları doğrulaması içindir.
 * Veritabanındaki karşılıkları: supabase/migrations/20261213000200_workspaces.sql
 */
import { z } from 'zod';

export const WORKSPACE_KINDS = ['platform', 'clinic', 'solo'] as const;
export const WorkspaceKind = z.enum(WORKSPACE_KINDS);
export type WorkspaceKind = z.infer<typeof WorkspaceKind>;

export const WORKSPACE_ROLES = ['owner', 'admin', 'expert', 'staff', 'client'] as const;
export const WorkspaceRole = z.enum(WORKSPACE_ROLES);
export type WorkspaceRole = z.infer<typeof WorkspaceRole>;

/** Klinik yönetimi: üyeler, içerik, ölçek yazma, tüm danışanlar. */
export const isManager = (r: WorkspaceRole | null | undefined): boolean =>
  r === 'owner' || r === 'admin';
/** Klinik veri ile çalışan roller (yönetici tüm danışanlar, uzman kendi danışanları). */
export const isClinician = (r: WorkspaceRole | null | undefined): boolean =>
  isManager(r) || r === 'expert';

/** Web adresinde ve davet bağlantısında görünen kısa ad (ör. "klinik-a"). */
export const WorkspaceSlug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/, 'Küçük harf, rakam ve tire; 3-48 karakter');

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Renk #RRGGBB biçiminde olmalı');

/**
 * Marka: uygulama ve web sayfası kliniğin adı, logosu ve renkleriyle görünür.
 * Bilinmeyen alan kabul edilmez (veritabanı da reddeder: internal.branding_ok).
 */
export const Branding = z
  .object({
    logo_key: z
      .string()
      .regex(/^[a-z0-9][a-z0-9/_.-]{2,255}$/, 'Geçersiz dosya anahtarı')
      .optional(),
    primary_color: HexColor.optional(),
    accent_color: HexColor.optional(),
    tagline: z.string().max(200).optional(),
    support_email: z.email().max(254).optional(),
    website: z.url().max(300).optional(),
  })
  .strict();
export type Branding = z.infer<typeof Branding>;

/** Davet kodu: 8-16 büyük harf/rakam; kullanıcı küçük harfle yazsa da kabul edilir. */
export const InviteCode = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{8,16}$/, 'Geçersiz davet kodu'));

/** Ortak kütüphane öğesi mi (Imustro'nun), yoksa kliniğe özel mi? */
export const isLibraryItem = (row: { workspace_id: string | null }): boolean =>
  row.workspace_id === null;
