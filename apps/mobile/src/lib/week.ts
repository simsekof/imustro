/**
 * "Bu hafta" ekranının saf mantığı: veritabanı satırlarından ekran modeli.
 * React Native'den bağımsız, testli.
 */
import type { BlockType } from '@imustro/shared';

export interface PageRow {
  id: string;
  title: string;
  position: number;
  required: boolean;
  hidden_by_default: boolean;
  day: { position: number; offset_days: number | null } | null;
  blocks: { type: string; position: number; props: Record<string, unknown> }[];
}

export type Kind = 'video' | 'audio' | 'exercise' | 'assessment' | 'reading';

export interface WeekItem {
  pageId: string;
  title: string;
  kind: Kind;
  minutes: number | null;
  dayLabel: string;
  /** Kaç gün sonra açılır (0 = açık). Gün sırası yumuşak kilittir. */
  opensIn: number;
}

export interface WeekOptions {
  /** Haftanın açıldığı an (seans günü ya da takvim). Yoksa her gün açık. */
  openedAt?: Date | null;
  now?: Date;
  /** Kuralla çıkarılan sayfalar. */
  skipped?: ReadonlySet<string>;
}

const DAY_MS = 86_400_000;

/** Günün açılmasına kalan gün: açılış + (offset ?? sıra-1) gün. */
export function opensIn(day: PageRow['day'], openedAt: Date | null | undefined, now: Date): number {
  if (!day || !openedAt) return 0;
  const start = new Date(openedAt);
  start.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const at = start.getTime() + (day.offset_days ?? day.position - 1) * DAY_MS;
  return Math.max(0, Math.round((at - today.getTime()) / DAY_MS));
}

const KIND_ORDER: readonly BlockType[] = ['video', 'audio', 'practice', 'exercise', 'assessment'];

/** Sayfanın baskın türü: varsa video/ses/egzersiz/ölçek, yoksa okuma. */
export function pageKind(blocks: PageRow['blocks']): Kind {
  for (const k of KIND_ORDER)
    if (blocks.some((b) => b.type === k)) return (k === 'practice' ? 'exercise' : k) as Kind;
  return 'reading';
}

function minutesOf(blocks: PageRow['blocks']): number | null {
  const sec = blocks.reduce(
    (s, b) => s + (typeof b.props.durationSec === 'number' ? b.props.durationSec : 0),
    0,
  );
  return sec > 0 ? Math.max(1, Math.round(sec / 60)) : null;
}

/**
 * Gizli sayfalar (kuralla açılanlar) `unlockedPageIds` içinde değilse çıkarılır.
 * Sıra: gün sırası, sonra sayfa sırası; güne bağlı olmayanlar sona.
 */
export function buildWeekItems(
  pages: readonly PageRow[],
  unlockedPageIds: ReadonlySet<string> = new Set(),
  opts: WeekOptions = {},
): WeekItem[] {
  const now = opts.now ?? new Date();
  return pages
    .filter((p) => !p.hidden_by_default || unlockedPageIds.has(p.id))
    .filter((p) => !opts.skipped?.has(p.id))
    .slice()
    .sort((a, b) => (a.day?.position ?? 99) - (b.day?.position ?? 99) || a.position - b.position)
    .map((p) => ({
      pageId: p.id,
      title: p.title,
      kind: pageKind(p.blocks),
      minutes: minutesOf(p.blocks),
      dayLabel: p.day ? `${p.day.position}. gün` : 'Ek',
      opensIn: opensIn(p.day, opts.openedAt, now),
    }));
}

export const KIND_LABEL: Record<Kind, string> = {
  video: 'Video',
  audio: 'Ses',
  exercise: 'Egzersiz',
  assessment: 'Kısa test',
  reading: 'Okuma',
};
