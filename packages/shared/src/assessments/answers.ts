import type { InstrumentDefinition, InstrumentItem } from './schema.js';

/** Bir yanıtı okunur metne çevirir (panel ve mobil aynı biçimi kullanır). */
export function formatAnswer(item: InstrumentItem, a: unknown): string {
  if (a === undefined || a === null || a === '') return '—';
  if (item.type === 'single_choice') {
    if (item.display === 'checkbox') return a === 1 ? 'Evet' : 'Hayır';
    return item.options.find((o) => o.value === a)?.label ?? String(a);
  }
  if (item.type === 'multi_choice' && Array.isArray(a))
    return a.map((v) => item.options.find((o) => o.value === v)?.label ?? String(v)).join(', ');
  return String(a);
}

export interface AnswerRow {
  id: string;
  text: string;
  now: string;
  /** Önceki doldurmadaki yanıt (madde kimliğiyle eşleşir; yoksa undefined). */
  before: string | undefined;
  changed: boolean;
}

/**
 * İki doldurmayı madde madde yan yana koyar. Sürümler farklıysa eşleşme
 * madde kimliğiyle yapılır; önceki sürümde olmayan maddede "önce" boş kalır.
 */
export function compareAnswers(
  def: InstrumentDefinition,
  answers: Record<string, unknown>,
  prev?: { def: InstrumentDefinition; answers: Record<string, unknown> } | null,
): AnswerRow[] {
  return def.items.map((item) => {
    const now = formatAnswer(item, answers[item.id]);
    const pItem = prev?.def.items.find((i) => i.id === item.id);
    const before = prev && pItem ? formatAnswer(pItem, prev.answers[item.id]) : undefined;
    return {
      id: item.id,
      text: item.text,
      now,
      before,
      changed: before !== undefined && before !== now,
    };
  });
}
