/**
 * İçerik düzenleyicisinin saf yardımcıları (ekrandan bağımsız, birim testli).
 * Sıralama `position` ile; silinen kardeşlerin bıraktığı boşluk sorun değil
 * (taşıma komşuyla yer değiştirir, ekleme en büyüğün bir fazlasını alır).
 */
import { Block, type BlockType, slugCode } from '@imustro/shared';

export interface PageRow {
  id: string;
  position: number;
  title: string;
  day_id: string | null;
  required: boolean;
  hidden_by_default: boolean;
}
export interface DayRow {
  id: string;
  position: number;
  title: string;
  offset_days: number | null;
}
export interface WeekRow {
  id: string;
  position: number;
  title: string;
  days: DayRow[];
  pages: PageRow[];
}
export interface ModuleRow {
  id: string;
  position: number;
  code: string;
  title: string;
  weeks: WeekRow[];
}

/** Tek sorguda tüm yapı (blok içerikleri gelmez). */
export const TREE_SELECT =
  'id, position, code, title, weeks(id, position, title, days(id, position, title, offset_days), pages(id, position, title, day_id, required, hidden_by_default))';

export const byPos = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

export const nextPosition = (rows: readonly { position: number }[]): number =>
  rows.reduce((m, r) => Math.max(m, r.position), 0) + 1;

/** Sürüm içinde benzersiz modül kodu (veritabanı kuralı: ^[a-z][a-z0-9_]{1,63}$). */
export function uniqueCode(title: string, taken: readonly string[]): string {
  let base = slugCode(title || 'modul', 56, 'modul');
  if (base.length < 2) base = `modul_${base}`;
  let code = base;
  for (let n = 2; taken.includes(code); n++) code = `${base}_${n}`;
  return code;
}

/** Haftanın sayfaları: güne bağlı olanlar gün altında, kalanlar "haftanın sayfaları". */
export function groupPages(week: WeekRow): {
  free: PageRow[];
  byDay: { day: DayRow; pages: PageRow[] }[];
} {
  const sorted = [...week.pages].sort(byPos);
  return {
    free: sorted.filter((p) => !p.day_id),
    byDay: [...week.days].sort(byPos).map((day) => ({
      day,
      pages: sorted.filter((p) => p.day_id === day.id),
    })),
  };
}

export function countTree(mods: readonly ModuleRow[]) {
  let weeks = 0;
  let pages = 0;
  for (const m of mods) {
    weeks += m.weeks.length;
    for (const w of m.weeks) pages += w.pages.length;
  }
  return { modules: mods.length, weeks, pages };
}

/** Yayın engelleri: veritabanı da denetler; burada önceden göstermek için. */
export function publishBlockers(
  mods: readonly ModuleRow[],
  blockCounts: ReadonlyMap<string, number>,
): string[] {
  const out: string[] = [];
  if (countTree(mods).pages === 0) out.push('Programda hiç sayfa yok.');
  for (const m of [...mods].sort(byPos))
    for (const w of [...m.weeks].sort(byPos))
      for (const p of [...w.pages].sort(byPos))
        if ((blockCounts.get(p.id) ?? 0) === 0)
          out.push(`"${m.title} › ${w.title} › ${p.title}" sayfası boş: en az bir blok ekleyin.`);
  return out;
}

export const BLOCK_LABEL: Record<BlockType, string> = {
  text: 'Metin',
  image: 'Görsel',
  video: 'Video',
  audio: 'Ses',
  assessment: 'Ölçek',
  exercise: 'Form / ödev',
  practice: 'Egzersiz',
};

/** Medya depolama bağlanana kadar eklenemeyen türler. */
export const MEDIA_TYPES: readonly BlockType[] = ['image', 'video', 'audio'];

export function emptyProps(type: BlockType): Record<string, unknown> {
  switch (type) {
    case 'text':
      return { md: '', style: { align: 'start', font: 'body', size: 'm' } };
    case 'assessment':
      return { instrumentVersionId: '' };
    case 'exercise':
      return { instrumentVersionId: '', prompt: '' };
    default:
      return {};
  }
}

/** Bloğun şemaya uygunluğu; uygun değilse kısa Türkçe açıklama. */
export function blockProblem(type: string, props: unknown): string | null {
  if (type === 'text' && !String((props as { md?: unknown })?.md ?? '').trim()) return 'Metin boş.';
  if (type === 'assessment' && !(props as { instrumentVersionId?: string })?.instrumentVersionId)
    return 'Ölçek seçin.';
  if (type === 'exercise' && !(props as { instrumentVersionId?: string })?.instrumentVersionId)
    return 'Form seçin.';
  if (type === 'practice' && !(props as { programVersionId?: string })?.programVersionId)
    return 'Egzersiz seçin.';
  const r = Block.safeParse({ type, props });
  if (r.success) return null;
  const i = r.error.issues[0];
  return i ? `${i.path.slice(1).join('.') || 'blok'}: ${i.message}` : 'Geçersiz blok';
}
