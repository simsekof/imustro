/**
 * Egzersiz / ödev formu düzenleyicisinin saf yardımcıları (birim testli).
 *
 * Form, ölçeklerle aynı `definition` JSON'unu kullanır; "alan türü" yalnız
 * soru türü + görünüm ipucudur: uzun not = text + multiline, 0–10 ölçek =
 * number + slider, onay kutusu = Evet/Hayır tek seçim + checkbox.
 */
import type {
  ExerciseSettings,
  InstrumentDefinition,
  InstrumentItem,
  Reminder,
} from '@imustro/shared';
import { nextItemId } from './instrumentDraft';

export type FieldKind = 'short' | 'long' | 'scale' | 'choice' | 'check';

export const FIELD_KIND_LABEL: Record<FieldKind, string> = {
  short: 'Kısa metin',
  long: 'Uzun metin (not)',
  scale: '0–10 ölçek',
  choice: 'Seçenekler',
  check: 'Onay kutusu',
};
export const FIELD_KINDS = Object.keys(FIELD_KIND_LABEL) as FieldKind[];

const YES_NO = [
  { value: 0, label: 'Hayır' },
  { value: 1, label: 'Evet' },
];

export function fieldKind(item: InstrumentItem): FieldKind {
  switch (item.type) {
    case 'text':
      return item.multiline ? 'long' : 'short';
    case 'number':
      return 'scale';
    case 'single_choice':
      return item.display === 'checkbox' ? 'check' : 'choice';
    case 'multi_choice':
      return 'choice';
  }
}

const DEFAULT_TEXT: Record<FieldKind, string> = {
  short: 'Yaşadığım durum',
  long: 'Notlarım',
  scale: 'Duygunun şiddeti',
  choice: 'Hangisi daha yakın?',
  check: 'Bugün egzersizi yaptım',
};

export function newField(items: readonly { id: string }[], kind: FieldKind): InstrumentItem {
  const id = nextItemId(items);
  const text = DEFAULT_TEXT[kind];
  switch (kind) {
    case 'short':
      return { id, text, type: 'text', required: false };
    case 'long':
      return { id, text, type: 'text', multiline: true, required: false };
    case 'scale':
      return { id, text, type: 'number', min: 0, max: 10, display: 'slider' };
    case 'choice':
      return {
        id,
        text,
        type: 'single_choice',
        options: [
          { value: 1, label: 'Seçenek 1' },
          { value: 2, label: 'Seçenek 2' },
        ],
      };
    case 'check':
      return {
        id,
        text,
        type: 'single_choice',
        display: 'checkbox',
        options: YES_NO,
        required: false,
      };
  }
}

export const emptyForm = (): InstrumentDefinition => ({
  instructions: '',
  items: [newField([], 'short'), newField([{ id: 's1' }], 'scale')],
});

/** Veritabanındaki tanım (taslakta boş olabilir) → düzenlenebilir form. */
export function asForm(def: unknown): InstrumentDefinition {
  const d = (def ?? {}) as Partial<InstrumentDefinition>;
  return {
    ...(typeof d.instructions === 'string'
      ? { instructions: d.instructions }
      : { instructions: '' }),
    items: Array.isArray(d.items) ? d.items : [],
  };
}

export function move<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const j = index + delta;
  if (j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[index], out[j]] = [out[j] as T, out[index] as T];
  return out;
}

/** Seçenek değerleri 1..n sırayla yeniden numaralanır (puanlama için tutarlı kalır). */
export function renumber(options: readonly { label: string }[]) {
  return options.map((o, i) => ({ value: i + 1, label: o.label }));
}

export const DAY_LABEL = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;

export const DEFAULT_REMINDER: Reminder = { mode: 'daily', time: '20:00', clientCanChange: true };

export interface FullSettings {
  reminder: Reminder;
  shareWithExpert: boolean;
}

/** Ayarların tam hali: eksik alanlar varsayılanla doldurulur. */
export function asSettings(raw: unknown): FullSettings {
  const s = (raw ?? {}) as ExerciseSettings;
  return {
    reminder: s.reminder ?? { mode: 'none', clientCanChange: true },
    shareWithExpert: s.shareWithExpert ?? true,
  };
}

/** Kullanıcı modu değiştirince o moda uygun hatırlatma (saat korunur). */
export function withMode(r: Reminder, mode: Reminder['mode']): Reminder {
  const time = 'time' in r ? r.time : '20:00';
  const clientCanChange = r.clientCanChange ?? true;
  switch (mode) {
    case 'none':
      return { mode, clientCanChange };
    case 'daily':
      return { mode, time, clientCanChange };
    case 'weekdays':
      return { mode, time, days: 'days' in r ? r.days : [1, 3, 5], clientCanChange };
    case 'after_session':
      return { mode, time, afterDays: 'afterDays' in r ? r.afterDays : 2, clientCanChange };
  }
}

/** Danışana gösterilecek tek cümlelik özet. */
export function reminderText(r: Reminder): string {
  switch (r.mode) {
    case 'none':
      return 'Hatırlatma yok; danışan istediği zaman doldurur.';
    case 'daily':
      return `Her gün ${r.time}'de, o gün doldurmadıysa hatırlatılır.`;
    case 'weekdays':
      return `${[...r.days]
        .sort()
        .map((d) => DAY_LABEL[d - 1])
        .join(', ')} günleri ${r.time}'de hatırlatılır.`;
    case 'after_session':
      return r.afterDays === 0
        ? `Seans günü ${r.time}'de bir kez hatırlatılır.`
        : `Seanstan ${r.afterDays} gün sonra ${r.time}'de bir kez hatırlatılır.`;
  }
}
