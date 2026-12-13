/**
 * Ölçek puanlama. Veritabanındaki `internal.score_response` ile AYNI algoritma:
 * kesin puan sunucuda hesaplanıp saklanır; bu fonksiyon panelde önizleme,
 * test verisi üretimi ve istemci tarafında anlık geri bildirim içindir.
 * İki tarafın aynı sonucu verdiği test/assessments.test.ts ve DB testlerinde sınanır.
 */
import type { Answers, InstrumentDefinition } from './schema.js';

export interface Band {
  label: string;
  level: number;
}

export interface Scores {
  total: number | null;
  subscales: Record<string, number | null>;
  bands: Record<string, Band>;
  answered: number;
}

export class AnswerError extends Error {}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function scoreResponse(def: InstrumentDefinition, answers: Answers): Scores {
  const values = new Map<string, number>();
  const scored: string[] = [];
  let answered = 0;

  for (const item of def.items) {
    const a = answers[item.id];
    if (item.type !== 'text') scored.push(item.id);
    if (a === undefined || a === null) {
      if (item.required ?? true) throw new AnswerError(`Zorunlu soru yanıtlanmadı: ${item.id}`);
      continue;
    }
    answered++;
    switch (item.type) {
      case 'single_choice': {
        if (typeof a !== 'number' || !item.options.some((o) => o.value === a))
          throw new AnswerError(`Geçersiz seçenek: ${item.id}`);
        let v = a;
        if (item.reverse) {
          const vs = item.options.map((o) => o.value);
          v = Math.min(...vs) + Math.max(...vs) - a;
        }
        values.set(item.id, v);
        break;
      }
      case 'multi_choice': {
        if (
          !Array.isArray(a) ||
          a.some((x) => typeof x !== 'number' || !item.options.some((o) => o.value === x))
        )
          throw new AnswerError(`Geçersiz seçenekler: ${item.id}`);
        values.set(
          item.id,
          (a as readonly number[]).reduce((s, x) => s + x, 0),
        );
        break;
      }
      case 'number': {
        if (typeof a !== 'number') throw new AnswerError(`Sayı bekleniyordu: ${item.id}`);
        if (a < item.min || a > item.max) throw new AnswerError(`Sayı aralık dışında: ${item.id}`);
        values.set(item.id, a);
        break;
      }
      case 'text': {
        if (typeof a !== 'string' || a.length > 4000)
          throw new AnswerError(`Geçersiz metin yanıtı: ${item.id}`);
        break;
      }
    }
  }

  const scaleScore = (method: 'sum' | 'mean', items: readonly string[]): number | null => {
    let sum = 0;
    let n = 0;
    for (const id of items) {
      const v = values.get(id);
      if (v === undefined) continue;
      sum += v;
      n++;
    }
    if (method === 'mean') return n === 0 ? null : round2(sum / n);
    return sum;
  };

  const all: Record<string, number | null> = {
    total: scaleScore(def.scoring?.total?.method ?? 'sum', def.scoring?.total?.items ?? scored),
  };
  for (const s of def.scoring?.subscales ?? []) all[s.code] = scaleScore(s.method, s.items);

  const bands: Record<string, Band> = {};
  for (const b of def.scoring?.bands ?? []) {
    const scale = b.scale ?? 'total';
    const v = all[scale];
    if (v === null || v === undefined || scale in bands) continue;
    if (v >= b.min && v <= b.max) bands[scale] = { label: b.label, level: b.level ?? 0 };
  }

  const { total, ...subscales } = all;
  return { total: total ?? null, subscales, bands, answered };
}
