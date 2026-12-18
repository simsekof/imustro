/**
 * Danışanın form / ölçek doldurmasının saf mantığı (React Native'den bağımsız, testli).
 * Kesin doğrulama ve puanlama sunucudadır (submit_assessment); burada yalnız
 * danışana anında "şu alan eksik" demek için hafif bir denetim var.
 */
import type { InstrumentDefinition, InstrumentItem, Reminder } from '@imustro/shared';

export type Answer = number | number[] | string | undefined;
export type AnswerMap = Record<string, Answer>;

export interface Task {
  assignmentId: string;
  versionId: string;
  instrumentId: string;
  name: string;
  purpose: 'assessment' | 'exercise';
  reminder: Reminder | null;
  shared: boolean;
  definition: InstrumentDefinition;
  /** Ölçek: sonraki ölçüm günü ('YYYY-MM-DD', sunucu hesaplar); egzersizde null. */
  nextDue: string | null;
  /** Yapılan ölçüm sayısı ve tekrarlıysa toplam (ör. 2/6). */
  done: number;
  times: number | null;
  /** Yanıtı yalnız danışanın uzmanı görür (ör. öykü formu). */
  expertOnly: boolean;
  /** Görüşme öncesi gönderildiyse bağlı randevu. */
  appointmentId: string | null;
}

export interface AssignmentRow {
  id: string;
  reminder: Reminder | null;
  share_with_expert: boolean;
  schedule?: { type: 'once' } | { type: 'recurring'; everyDays: number; times: number } | null;
  next_due?: string | null;
  done_count?: number | null;
  appointment_id?: string | null;
  instrument_version: {
    id: string;
    definition: InstrumentDefinition;
    instrument: {
      id: string;
      name: string;
      purpose: 'assessment' | 'exercise';
      expert_only?: boolean;
    } | null;
  } | null;
}

export function toTasks(rows: readonly AssignmentRow[]): Task[] {
  const out: Task[] = [];
  for (const r of rows) {
    const v = r.instrument_version;
    if (!v?.instrument) continue;
    out.push({
      assignmentId: r.id,
      versionId: v.id,
      instrumentId: v.instrument.id,
      name: v.instrument.name,
      purpose: v.instrument.purpose,
      reminder: r.reminder,
      shared: r.share_with_expert,
      definition: v.definition,
      nextDue: r.next_due ?? null,
      done: r.done_count ?? 0,
      times: r.schedule?.type === 'recurring' ? r.schedule.times : null,
      expertOnly: !!v.instrument.expert_only,
      appointmentId: r.appointment_id ?? null,
    });
  }
  // Egzersiz formları üstte (günlük iş), ölçekler sonra.
  return out.sort((a, b) =>
    a.purpose === b.purpose
      ? a.name.localeCompare(b.name, 'tr')
      : a.purpose === 'exercise'
        ? -1
        : 1,
  );
}

/** Telefonun yerel takvim günü ('YYYY-MM-DD'). */
export const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Ölçeğin sırası geldi mi? (egzersiz/form her zaman açık) */
export const isTaskDue = (t: Pick<Task, 'purpose' | 'nextDue'>, today: string) =>
  t.purpose !== 'assessment' || t.nextDue === null || t.nextDue <= today;

/** "31 Ara" gibi kısa gün. */
export const fmtDueDay = (day: string) =>
  new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(
    new Date(`${day}T12:00:00`),
  );

const isEmpty = (a: Answer) =>
  a === undefined || (typeof a === 'string' && !a.trim()) || (Array.isArray(a) && a.length === 0);

/** Yanıtlanmamış zorunlu alanların kimlikleri (onay kutusu boşsa "Hayır" sayılır). */
export function missingRequired(def: InstrumentDefinition, answers: AnswerMap): string[] {
  return def.items
    .filter((i) => i.required !== false && !isCheckbox(i) && isEmpty(answers[i.id]))
    .map((i) => i.id);
}

export const isCheckbox = (i: InstrumentItem) =>
  i.type === 'single_choice' && i.display === 'checkbox';

/** Sunucuya gidecek yanıt: boşlar atılır, metinler kırpılır, onay kutusu 0/1 olur. */
export function toPayload(def: InstrumentDefinition, answers: AnswerMap): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const i of def.items) {
    const a = answers[i.id];
    if (isCheckbox(i)) {
      out[i.id] = a === 1 ? 1 : 0;
      continue;
    }
    if (isEmpty(a)) continue;
    out[i.id] = typeof a === 'string' ? a.trim().slice(0, 4000) : a;
  }
  return out;
}

/** Sayı alanı küçük aralıktaysa (ör. 0–10) dokunulan rakamlar, değilse klavye. */
export const showsChips = (i: InstrumentItem) =>
  i.type === 'number' && Number.isInteger(i.min) && Number.isInteger(i.max) && i.max - i.min <= 10;

/** "bugün", "dün", "3 gün önce", sonra tarih. */
export function relativeDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => Math.floor((x.getTime() - x.getTimezoneOffset() * 60_000) / 86_400_000);
  const diff = day(now) - day(d);
  if (diff <= 0) return 'bugün';
  if (diff === 1) return 'dün';
  if (diff < 7) return `${diff} gün önce`;
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
}

/** Önceki kayıt özetinde gösterilecek ilk dolu metin ya da sayı. */
export function entrySummary(def: InstrumentDefinition, answers: Record<string, unknown>): string {
  for (const i of def.items) {
    const a = answers[i.id];
    if (typeof a === 'string' && a.trim()) return a.trim().slice(0, 120);
  }
  for (const i of def.items) {
    const a = answers[i.id];
    if (i.type === 'number' && typeof a === 'number') return `${i.text}: ${a}`;
  }
  return 'Kayıt';
}
