import { scaleRange, scoredScales } from './alerts.js';
import type { InstrumentDefinition, InstrumentItem } from './schema.js';
import type { Scores } from './score.js';

/**
 * Bir maddenin puana katkısı (`scoreResponse` ile aynı kural): ters maddede
 * seçenek değeri çevrilir. Metin maddesi ya da yanıtsızsa null.
 */
export function itemPoints(item: InstrumentItem, a: unknown): number | null {
  if (a === undefined || a === null || item.type === 'text') return null;
  if (item.type === 'single_choice') {
    if (typeof a !== 'number') return null;
    if (!item.reverse) return a;
    const vs = item.options.map((o) => o.value);
    return Math.min(...vs) + Math.max(...vs) - a;
  }
  if (item.type === 'multi_choice')
    return Array.isArray(a)
      ? a.reduce<number>((s, x) => s + (typeof x === 'number' ? x : 0), 0)
      : null;
  return typeof a === 'number' ? a : null;
}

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
  /** Puanlanan madde mi (metin maddesi değil). */
  scored: boolean;
  reverse: boolean;
  nowPoints: number | null;
  beforePoints: number | null | undefined;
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
      scored: item.type !== 'text',
      reverse: item.type === 'single_choice' && !!item.reverse,
      nowPoints: itemPoints(item, answers[item.id]),
      beforePoints: prev && pItem ? itemPoints(pItem, prev.answers[item.id]) : undefined,
    };
  });
}

export interface ScoreLine {
  code: string;
  name: string;
  value: number | null;
  min: number;
  max: number;
  /** Yorum aralığı etiketi (ör. "Orta"); tanımlı değilse yok. */
  band?: string;
  /** Önceki doldurmadaki puan ve fark (şimdi − önce). */
  before?: number | null;
  diff?: number;
}

/** Sonuç kutusu: toplam ve alt ölçekler, alabileceği aralık, yorum ve önceki ile fark. */
export function scoreSummary(
  def: InstrumentDefinition,
  scores: Pick<Scores, 'total' | 'subscales' | 'bands'>,
  prev?: Pick<Scores, 'total' | 'subscales'> | null,
): ScoreLine[] {
  const pick = (s: Pick<Scores, 'total' | 'subscales'>, code: string) =>
    code === 'total' ? s.total : (s.subscales[code] ?? null);
  return scoredScales(def).map((sc) => {
    const value = pick(scores, sc.code);
    const { min, max } = scaleRange(def, sc.code);
    const line: ScoreLine = { code: sc.code, name: sc.name, value, min, max };
    const band = scores.bands?.[sc.code]?.label;
    if (band) line.band = band;
    if (prev) {
      const b = pick(prev, sc.code);
      line.before = b;
      if (typeof b === 'number' && typeof value === 'number')
        line.diff = Math.round((value - b) * 100) / 100;
    }
    return line;
  });
}

/** "Önceki 34 → 28 · 6 puan düştü" (iyi/kötü yorumu yok: yön ölçeğe göre değişir). */
export function diffText(l: Pick<ScoreLine, 'before' | 'diff' | 'value'>): string | null {
  if (typeof l.before !== 'number' || l.diff === undefined) return null;
  const d = Math.abs(l.diff);
  const tail = l.diff === 0 ? 'değişmedi' : `${d} puan ${l.diff > 0 ? 'arttı' : 'düştü'}`;
  return `Önceki ${l.before} → ${l.value} · ${tail}`;
}

/** Puan ortalama ile mi hesaplanıyor (toplam ya da alt ölçek). */
export function isMeanScale(def: InstrumentDefinition, code: string): boolean {
  return code === 'total'
    ? def.scoring?.total?.method === 'mean'
    : def.scoring?.subscales?.find((x) => x.code === code)?.method === 'mean';
}
