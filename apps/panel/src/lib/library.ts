/** İçerik kütüphanesi ekranının veri türleri ve saf süzme yardımcıları. */

export interface LibraryItem {
  item_type: 'program' | 'form';
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  program_kind: 'course' | 'exercise' | null;
  visibility: 'private' | 'library';
  copied: boolean;
  published_version_id: string | null;
  published_version: number | null;
  draft_version: number | null;
  modules: number | null;
  weeks: number | null;
  pages: number | null;
  fields: number | null;
  clients: number;
  /** Yalnız Imustro kütüphanesindeki içerikte dolu (terapi yaklaşımı kimlikleri). */
  approaches: string[];
}

export interface Approach {
  id: string;
  name: string;
  position: number;
  active: boolean;
}

export type LibraryFilter = 'all' | 'course' | 'exercise' | 'form';
export type LibraryTab = 'own' | 'library';

export const FILTER_LABEL: Record<LibraryFilter, string> = {
  all: 'Tümü',
  course: 'Programlar',
  exercise: 'Egzersizler',
  form: 'Formlar / ödevler',
};

export const filterKey = (i: LibraryItem): Exclude<LibraryFilter, 'all'> =>
  i.item_type === 'form' ? 'form' : i.program_kind === 'exercise' ? 'exercise' : 'course';

/** Türkçe büyük/küçük harf ve aksanlardan bağımsız arama. */
export const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/ı/g, 'i');

export function filterItems(
  items: readonly LibraryItem[],
  o: {
    workspaceId: string;
    tab: LibraryTab;
    filter: LibraryFilter;
    query: string;
    approach?: string | null;
  },
): LibraryItem[] {
  const q = fold(o.query.trim());
  return items.filter(
    (i) =>
      (o.tab === 'own') === (i.workspace_id === o.workspaceId) &&
      (!o.approach || (i.approaches ?? []).includes(o.approach)) &&
      (o.filter === 'all' || filterKey(i) === o.filter) &&
      (!q || fold(`${i.name} ${i.description}`).includes(q)),
  );
}

export function countsByFilter(
  items: readonly LibraryItem[],
  o: { workspaceId: string; tab: LibraryTab; query: string; approach?: string | null },
): Record<LibraryFilter, number> {
  const base = filterItems(items, { ...o, filter: 'all' });
  const out: Record<LibraryFilter, number> = { all: base.length, course: 0, exercise: 0, form: 0 };
  for (const i of base) out[filterKey(i)]++;
  return out;
}

/** Kartın alt satırı: "2 modül · 12 hafta · 48 sayfa · 14 danışan bu programda". */
export function summaryLine(i: LibraryItem, own: boolean): string {
  const parts: string[] = [];
  if (i.item_type === 'form') parts.push(`${i.fields ?? 0} alan`);
  else {
    if (i.program_kind === 'course') parts.push(`${i.modules ?? 0} modül`, `${i.weeks ?? 0} hafta`);
    parts.push(`${i.pages ?? 0} sayfa`);
  }
  if (own) {
    if (!i.published_version) parts.push('henüz yayında değil');
    else if (i.clients > 0)
      parts.push(`${i.clients} danışan ${i.item_type === 'form' ? 'dolduruyor' : 'bu programda'}`);
  }
  return parts.join(' · ');
}

export const editPath = (i: LibraryItem) =>
  i.item_type === 'form' ? `/kutuphane/form/${i.id}` : `/kutuphane/${i.id}`;

/**
 * Kütüphane içeriğini yaklaşım başlıkları altında toplar (liste sırasıyla).
 * Bir içerik birden çok yaklaşımdaysa her birinde görünür; etiketsizler "Diğer".
 */
export function groupByApproach(
  items: readonly LibraryItem[],
  approaches: readonly Approach[],
): { id: string | null; name: string; items: LibraryItem[] }[] {
  const groups = [...approaches]
    .filter((a) => a.active)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'tr'))
    .map((a) => ({
      id: a.id as string | null,
      name: a.name,
      items: items.filter((i) => (i.approaches ?? []).includes(a.id)),
    }))
    .filter((g) => g.items.length > 0);
  const known = new Set(approaches.filter((a) => a.active).map((a) => a.id));
  const rest = items.filter((i) => !(i.approaches ?? []).some((x) => known.has(x)));
  if (rest.length) groups.push({ id: null, name: 'Diğer', items: rest });
  return groups;
}
