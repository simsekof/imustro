import { InstrumentDefinition } from '@imustro/shared';
import { describe, expect, it } from 'vitest';
import {
  changeType,
  moveItem,
  newItem,
  nextItemId,
  removeItem,
  slugCode,
} from '../src/lib/instrumentDraft';

describe('ölçek oluşturucu yardımcıları', () => {
  it('Türkçe addan geçerli kod üretir', () => {
    expect(slugCode('Uyku Kalitesi Ölçeği')).toBe('uyku_kalitesi_olcegi');
    expect(slugCode('İŞ Doyumu')).toBe('is_doyumu');
    expect(slugCode('5 soruluk')).toMatch(/^[a-z][a-z0-9_]{1,63}$/);
  });

  it('boş soru kimliği bulur', () => {
    expect(nextItemId([{ id: 's1' }, { id: 's2' }])).toBe('s3');
    expect(nextItemId([{ id: 's3' }])).toBe('s2');
  });

  it('yeni soru varsayılan seçeneklerle gelir ve tür değişince artık alan kalmaz', () => {
    const item = newItem([]);
    expect(item.type).toBe('single_choice');
    const num = changeType(item, 'number');
    expect(num).toEqual({ id: 's1', text: '', type: 'number', min: 0, max: 10 });
    expect('options' in num).toBe(false);
  });

  it('soru silinince puanlamadaki atıflar da temizlenir ve tanım geçerli kalır', () => {
    const d = {
      items: [
        { ...newItem([]), text: 'a' },
        { ...newItem([{ id: 's1' }]), text: 'b' },
      ],
      scoring: {
        subscales: [{ code: 'x', name: 'X', method: 'sum' as const, items: ['s1', 's2'] }],
      },
    };
    const out = removeItem(d, 's2');
    expect(out.items.map((i) => i.id)).toEqual(['s1']);
    expect(out.scoring?.subscales?.[0]?.items).toEqual(['s1']);
    expect(InstrumentDefinition.safeParse(out).success).toBe(true);
  });

  it('sıra değiştirir, kenarda olduğu gibi bırakır', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});
