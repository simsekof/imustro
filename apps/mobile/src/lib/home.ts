/**
 * Ana ekran ve widget'ın saf mantığı (React Native'den bağımsız, testli).
 * Widget'a yalnız sayılar gider: duygu, not, uzman adı ya da içerik adı yok.
 */
import { isTaskDue, localDay, type Task } from './forms';

export type TileKind = 'program' | 'exercise' | 'homework' | 'scale';

export interface HomeCounts {
  /** Bu hafta açılmış ama tamamlanmamış ekran sayısı. */
  programLeft: number;
  programTotal: number;
  /** Haftanın egzersiz kartları. */
  exercises: number;
  /** Bugün henüz doldurulmamış ödev (egzersiz formu) sayısı. */
  homework: number;
  /** Bekleyen ölçekler. */
  scales: number;
  /** Sıradaki işin kutusu (yeşil çerçeve). */
  next: TileKind | null;
}

export interface WeekLike {
  open: boolean;
  items: { pageId: string; opensIn: number }[];
  done: ReadonlySet<string>;
  practices: readonly unknown[];
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export function homeCounts(
  week: WeekLike | null,
  tasks: readonly Task[],
  last: Readonly<Record<string, string>>,
  now: Date,
): HomeCounts {
  const openItems = week?.open ? week.items.filter((i) => i.opensIn === 0) : [];
  const programLeft = openItems.filter((i) => !week?.done.has(i.pageId)).length;
  const homework = tasks.filter(
    (t) =>
      t.purpose === 'exercise' &&
      !(last[t.assignmentId] && sameDay(new Date(last[t.assignmentId] as string), now)),
  ).length;
  // Ölçek yalnız sırası geldiyse bekliyor sayılır (tekrarlıda doldurulunca düşer).
  const scales = tasks.filter(
    (t) => t.purpose === 'assessment' && isTaskDue(t, localDay(now)),
  ).length;
  const exercises = week?.open ? week.practices.length : 0;
  const next: TileKind | null =
    programLeft > 0
      ? 'program'
      : homework > 0
        ? 'homework'
        : scales > 0
          ? 'scale'
          : exercises > 0
            ? 'exercise'
            : null;
  return { programLeft, programTotal: week?.items.length ?? 0, exercises, homework, scales, next };
}

export function tileSubtitle(kind: TileKind, c: HomeCounts): string {
  switch (kind) {
    case 'program':
      return c.programTotal === 0
        ? 'Henüz başlamadı'
        : c.programLeft === 0
          ? 'Açık adımlar tamam'
          : `Bugün ${c.programLeft} adım`;
    case 'exercise':
      return c.exercises === 0 ? 'Bu hafta yok' : `Bu hafta ${c.exercises}`;
    case 'homework':
      return c.homework === 0 ? 'Bugünkü tamam' : `${c.homework} bekliyor`;
    case 'scale':
      return c.scales === 0 ? 'Bekleyen yok' : `${c.scales} bekliyor`;
  }
}

export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 5 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar';
}

// ---------------------------------------------------------------- widget

export interface WidgetPrefs {
  mood: boolean;
  program: boolean;
  exercises: boolean;
  homework: boolean;
  scales: boolean;
  appointment: boolean;
}

/** Varsayılan: yalnız "Bugün nasılsın?". */
export const DEFAULT_WIDGET_PREFS: WidgetPrefs = {
  mood: true,
  program: false,
  exercises: false,
  homework: false,
  scales: false,
  appointment: false,
};

export const WIDGET_PART_LABEL: Record<keyof WidgetPrefs, string> = {
  mood: 'Bugün nasılsın?',
  program: 'Programım',
  exercises: 'Egzersizlerim',
  homework: 'Ödevlerim',
  scales: 'Ölçeklerim',
  appointment: 'Sıradaki görüşmem',
};

export interface WidgetRow {
  key: string;
  label: string;
  value: string;
  url: string;
}

/** Widget'a giden tek nesne: JSON, küçük, kişisel içerik yok. */
export interface WidgetSnapshot {
  title: string;
  moods: { key: string; emoji: string; url: string }[];
  rows: WidgetRow[];
  /** Hiçbir parça seçilmemişse uygulamayı açan bağlantı. */
  url: string;
}

export function widgetSnapshot(
  prefs: WidgetPrefs,
  moods: readonly { key: string; emoji: string }[],
  c: HomeCounts | null,
  moodEnabled: boolean,
  /** Sıradaki görüşmenin kısa zamanı ("17 Ara 14:00"); uzman adı yok. */
  appt: string | null = null,
): WidgetSnapshot {
  const rows: WidgetRow[] = [];
  const n = (v: number | undefined) => (c ? String(v ?? 0) : '–');
  if (prefs.program)
    rows.push({
      key: 'program',
      label: 'Bugünün adımları',
      value: n(c?.programLeft),
      url: 'imustro://program',
    });
  if (prefs.exercises)
    rows.push({
      key: 'exercises',
      label: 'Egzersiz',
      value: n(c?.exercises),
      url: 'imustro://liste/egzersiz',
    });
  if (prefs.homework)
    rows.push({
      key: 'homework',
      label: 'Ödev',
      value: n(c?.homework),
      url: 'imustro://liste/odev',
    });
  if (prefs.scales)
    rows.push({ key: 'scales', label: 'Ölçek', value: n(c?.scales), url: 'imustro://liste/olcek' });
  if (prefs.appointment)
    rows.push({
      key: 'appointment',
      label: 'Sıradaki görüşme',
      value: appt ?? '–',
      url: 'imustro://randevu',
    });
  const showMood = prefs.mood && moodEnabled;
  return {
    title: showMood ? 'Bugün nasılsın?' : 'Bugün',
    moods: showMood
      ? moods.map((m) => ({ key: m.key, emoji: m.emoji, url: `imustro://?duygu=${m.key}` }))
      : [],
    rows,
    url: 'imustro://',
  };
}

/**
 * Ana ekrandaki Duygu Kartları yalnız klinik ayarıyla kapanır; danışanın eski
 * "Gizle" tercihi (prefs.moodHidden) artık dikkate alınmaz.
 */
export function moodCardVisible(
  moodEnabled: boolean,
  moodCount: number,
  _prefs?: { moodHidden?: boolean },
): boolean {
  return moodEnabled && moodCount > 0;
}
