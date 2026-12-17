import { describe, expect, it } from 'vitest';
import { chartGeometry } from '../src/lib/progress';

describe('gelişim grafiği', () => {
  const box = { width: 100, height: 60, pad: 10 };
  it('noktaları zamana ve puana göre yerleştirir, düşük puan aşağıda', () => {
    const g = chartGeometry(
      [
        { at: '2026-12-01T00:00:00Z', value: 20 },
        { at: '2026-12-11T00:00:00Z', value: 10 },
      ],
      box,
    );
    expect(g?.dots.map((d) => [d.x, d.y])).toEqual([
      [10, 10],
      [90, 50],
    ]);
    expect(g?.path).toBe('M10,10 L90,50');
  });
  it('tek nokta ortada durur, verilen aralığı kullanır', () => {
    const g = chartGeometry([{ at: '2026-12-01T00:00:00Z', value: 5 }], box, { min: 0, max: 10 });
    expect(g?.dots[0]).toMatchObject({ x: 50, y: 30 });
  });
  it('boş veride grafik yok', () => {
    expect(chartGeometry([], box)).toBeNull();
  });
});
