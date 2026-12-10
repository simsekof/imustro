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
}

const KIND_ORDER: readonly BlockType[] = ['video', 'audio', 'exercise', 'assessment'];

/** Sayfanın baskın türü: varsa video/ses/egzersiz/ölçek, yoksa okuma. */
export function pageKind(blocks: PageRow['blocks']): Kind {
  for (const k of KIND_ORDER) if (blocks.some((b) => b.type === k)) return k as Kind;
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
): WeekItem[] {
  return pages
    .filter((p) => !p.hidden_by_default || unlockedPageIds.has(p.id))
    .slice()
    .sort((a, b) => (a.day?.position ?? 99) - (b.day?.position ?? 99) || a.position - b.position)
    .map((p) => ({
      pageId: p.id,
      title: p.title,
      kind: pageKind(p.blocks),
      minutes: minutesOf(p.blocks),
      dayLabel: p.day ? `${p.day.position}. gün` : 'Ek',
    }));
}

export const KIND_LABEL: Record<Kind, string> = {
  video: 'Video',
  audio: 'Ses',
  exercise: 'Egzersiz',
  assessment: 'Kısa test',
  reading: 'Okuma',
};
