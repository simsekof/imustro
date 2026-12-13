/**
 * Ölçek oluşturucunun saf yardımcıları (ekrandan bağımsız, birim testli).
 * Taslak, veritabanındaki `definition` JSON'unun ta kendisidir: ekranın
 * kaydettiği şey ile yayın sırasında doğrulanan şey aynıdır.
 */
import type { InstrumentDefinition, InstrumentItem } from '@imustro/shared';

export type ItemType = InstrumentItem['type'];
export type Draft = InstrumentDefinition;

export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  single_choice: 'Tek seçim',
  multi_choice: 'Çoklu seçim',
  number: 'Sayı',
  text: 'Serbest metin (puanlanmaz)',
};

const TR: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** "Uyku Kalitesi Ölçeği" → "uyku_kalitesi_olcegi" (veritabanı kod kuralına uygun). */
export function slugCode(name: string): string {
  const s = name
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşü]/g, (c) => TR[c] ?? c)
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return /^[a-z]/.test(s) ? s : `olcek_${s}`.replace(/_+$/, '').slice(0, 63);
}

/** Kullanılmamış en küçük "s<n>" soru kimliği. */
export function nextItemId(items: readonly { id: string }[]): string {
  const used = new Set(items.map((i) => i.id));
  let n = items.length + 1;
  while (used.has(`s${n}`)) n++;
  return `s${n}`;
}

/** Sık kullanılan 0–3 Likert seçenekleri; yönetici etiketleri değiştirebilir. */
export const DEFAULT_OPTIONS = [
  { value: 0, label: 'Hiç' },
  { value: 1, label: 'Bazen' },
  { value: 2, label: 'Sık sık' },
  { value: 3, label: 'Her zaman' },
];

export function newItem(
  items: readonly { id: string }[],
  type: ItemType = 'single_choice',
): InstrumentItem {
  return changeType({ id: nextItemId(items), text: '', type: 'text' }, type);
}

/** Soru türü değişince yalnız o türün alanları kalır (geçersiz artık alan bırakmaz). */
export function changeType(item: InstrumentItem, type: ItemType): InstrumentItem {
  const base = {
    id: item.id,
    text: item.text,
    ...(item.required === false ? { required: false } : {}),
  };
  const options = 'options' in item ? item.options : DEFAULT_OPTIONS;
  switch (type) {
    case 'single_choice':
      return { ...base, type, options };
    case 'multi_choice':
      return { ...base, type, options };
    case 'number':
      return { ...base, type, min: 0, max: 10 };
    case 'text':
      return { ...base, type };
  }
}

/** Soru silinince puanlamadaki bütün atıfları da temizler. */
export function removeItem(d: Draft, id: string): Draft {
  const scoring = d.scoring;
  return {
    items: d.items.filter((i) => i.id !== id),
    ...(scoring
      ? {
          scoring: {
            ...scoring,
            ...(scoring.total?.items
              ? { total: { ...scoring.total, items: scoring.total.items.filter((x) => x !== id) } }
              : {}),
            ...(scoring.subscales
              ? {
                  subscales: scoring.subscales.map((s) => ({
                    ...s,
                    items: s.items.filter((x) => x !== id),
                  })),
                }
              : {}),
          },
        }
      : {}),
  };
}

export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const j = index + delta;
  if (j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[index], out[j]] = [out[j] as T, out[index] as T];
  return out;
}

/** Zod hata listesini kullanıcıya gösterilecek kısa satırlara çevirir. */
export function issueLines(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  d: Draft,
): string[] {
  return issues.slice(0, 8).map((i) => {
    const [head, idx] = i.path;
    if (head === 'items' && typeof idx === 'number') {
      return `${idx + 1}. soru (${d.items[idx]?.id ?? '?'}): ${i.message}`;
    }
    return i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message;
  });
}
