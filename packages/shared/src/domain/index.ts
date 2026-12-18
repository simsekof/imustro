/**
 * Alan (domain) sabitleri.
 *
 * Burada yalnızca kodun dallandığı, kapalı kümeler durur (roller, durumlar).
 * Unvanlar, seans türleri, fiyatlar gibi işletme verileri veritabanındadır;
 * burada sadece bunlara verilen anahtarların biçimi tanımlanır.
 */
import { z } from 'zod';

/**
 * Roller çalışma alanı (klinik) başınadır: bir kişi A kliniğinde danışan,
 * B'de uzman olabilir. Platform (Imustro) yöneticiliği ayrı bir bayraktır.
 */
export const ROLES = ['owner', 'admin', 'expert', 'secretary', 'client'] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

/** Paneli kullanan roller (danışan mobil uygulamayı kullanır). */
export const STAFF_ROLES = ['owner', 'admin', 'expert'] as const satisfies readonly Role[];
/** Klinik ayarlarını, üyeleri ve markayı yöneten roller. */
export const MANAGER_ROLES = ['owner', 'admin'] as const satisfies readonly Role[];

export const WORKSPACE_KINDS = ['platform', 'clinic', 'solo'] as const;
export type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];

/** Bir kaydın yaşam döngüsü; içerik, program ve ayarlar için ortak. */
export const PUBLISH_STATES = ['draft', 'published', 'archived'] as const;
export const PublishState = z.enum(PUBLISH_STATES);
export type PublishState = z.infer<typeof PublishState>;

/** Programdaki bir haftanın danışan için durumu. */
export const ENROLLMENT_WEEK_STATES = [
  'locked',
  'open',
  'session_done',
  'goals_met',
  'repeat',
] as const;
export const EnrollmentWeekState = z.enum(ENROLLMENT_WEEK_STATES);
export type EnrollmentWeekState = z.infer<typeof EnrollmentWeekState>;

/**
 * Veritabanındaki kod alanları (track, unvan, fiyat kalemi) için ortak biçim:
 * küçük harf, rakam ve alt çizgi. Örn: "short_20", "clinical_psychologist".
 */
export const Code = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, 'Kod küçük harf, rakam ve alt çizgiden oluşmalı');
export type Code = z.infer<typeof Code>;

export * from './agenda.js';
export * from './mood.js';
export * from './program.js';
