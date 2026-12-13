/** Hatırlatmanın insan diliyle özeti: panelde ve danışan uygulamasında aynı cümle. */
import type { Reminder } from './schema.js';

export const DAY_LABEL = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;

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
