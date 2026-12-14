/**
 * Program düzenleyicisinin ekrandan bağımsız yardımcıları (birim testli).
 * Ekranda kullanılan sözcükler: Bölüm (= modül, isteğe bağlı), Hafta,
 * Gün (isteğe bağlı), Ekran (= sayfa).
 */

import type { Reminder } from '@imustro/shared';
import { byPos, type DayRow, type ModuleRow, type PageRow, type WeekRow } from './contentTree';

/** Sihirbazın önerdiği günler: seans günü, 1., 3. ve 5. gün. */
export const DEFAULT_DAY_OFFSETS = [0, 1, 3, 5] as const;

/** Haftaların açılışı (program_versions.unlock). */
export type Unlock = { mode: 'session' } | { mode: 'calendar'; everyDays: number };
/** Programa özel hatırlatmalar (program_versions.reminders); olmayan = genel ayar. */
export interface ProgramReminders {
  newWeek?: boolean;
  inactivityDays?: number;
  expertAlertDay?: number;
  time?: string;
  reminder?: Reminder;
}
export const isCalendar = (u: Unlock | undefined): boolean => u?.mode === 'calendar';

export function dayLabel(
  day: Pick<DayRow, 'offset_days' | 'position' | 'title'>,
  calendar = false,
): string {
  if (day.title) return day.title;
  if (day.offset_days === 0) return calendar ? 'Açılış günü' : 'Seans günü';
  if (day.offset_days !== null) return `${day.offset_days}. gün`;
  return `Gün ${day.position}`;
}

export function dayWhen(offset: number | null, calendar = false): string {
  if (offset === null) return 'Sırayla açılır';
  if (calendar) return offset === 0 ? 'Hafta açılınca' : `Hafta açıldıktan ${offset} gün sonra`;
  if (offset === 0) return 'Seans biter bitmez açılır';
  return `Seanstan ${offset} gün sonra açılır`;
}

export interface FlatWeek {
  week: WeekRow;
  module: ModuleRow;
  /** Program boyunca 1'den başlayan hafta numarası. */
  number: number;
}

/** Bölümler sırayla, içlerindeki haftalar sırayla: danışanın yolu. */
export function flattenWeeks(mods: readonly ModuleRow[]): FlatWeek[] {
  const out: FlatWeek[] = [];
  for (const m of [...mods].sort(byPos))
    for (const w of [...m.weeks].sort(byPos))
      out.push({ week: w, module: m, number: out.length + 1 });
  return out;
}

export type WeekState = 'empty' | 'partial' | 'done';

/** Boş: hiç ekran yok. Eksik: içeriği olmayan ekran var. Tamam: her ekranda içerik var. */
export function weekState(week: WeekRow, blockCounts: ReadonlyMap<string, number>): WeekState {
  if (week.pages.length === 0) return 'empty';
  return week.pages.every((p) => (blockCounts.get(p.id) ?? 0) > 0) ? 'done' : 'partial';
}

export function weekSummary(week: WeekRow, state: WeekState): string {
  if (state === 'empty') return 'Boş · doldurmak için tıklayın';
  const days = week.days.length ? `${week.days.length} gün · ` : '';
  return state === 'done'
    ? `✓ ${days}${week.pages.length} ekran`
    : `${week.pages.length} ekran · bazıları boş`;
}

/** Programın genel durumu (adım çubuğu için). */
export function progress(mods: readonly ModuleRow[], blockCounts: ReadonlyMap<string, number>) {
  const flat = flattenWeeks(mods);
  const done = flat.filter((f) => weekState(f.week, blockCounts) === 'done').length;
  return { weeks: flat.length, done, empty: flat.length - done };
}

/** Toplam haftayı bölümlere olabildiğince eşit böler (ör. 12 → [6, 6]; 7 → [4, 3]). */
export function splitWeeks(total: number, parts: number): number[] {
  const p = Math.max(1, Math.min(parts, total));
  const base = Math.floor(total / p);
  return Array.from({ length: p }, (_, i) => base + (i < total % p ? 1 : 0));
}

/** Haftanın ekranları gün sütunlarına: günü olmayanlar "Haftanın ekranları" sütununa. */
export function columns(week: WeekRow): { day: DayRow | null; pages: PageRow[] }[] {
  const pages = [...week.pages].sort(byPos);
  const days = [...week.days].sort(byPos);
  const cols: { day: DayRow | null; pages: PageRow[] }[] = days.map((d) => ({
    day: d,
    pages: pages.filter((p) => p.day_id === d.id),
  }));
  const free = pages.filter((p) => !p.day_id);
  if (free.length || days.length === 0) cols.unshift({ day: null, pages: free });
  return cols;
}
