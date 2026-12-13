/**
 * Gelişim grafiği ve ölçüm takvimi için saf hesaplar (birim testli).
 */

export interface Point {
  at: string;
  value: number;
}

export interface ChartGeometry {
  path: string;
  dots: { x: number; y: number; value: number; at: string }[];
  yMin: number;
  yMax: number;
}

/** Noktaları verilen kutuya yerleştirir; tek noktada çizgi yerine nokta kalır. */
export function chartGeometry(
  points: readonly Point[],
  box: { width: number; height: number; pad: number },
  yRange?: { min: number; max: number },
): ChartGeometry | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => a.at.localeCompare(b.at));
  const values = sorted.map((p) => p.value);
  let yMin = yRange?.min ?? Math.min(...values);
  let yMax = yRange?.max ?? Math.max(...values);
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  const t0 = Date.parse(sorted[0]?.at ?? '');
  const t1 = Date.parse(sorted[sorted.length - 1]?.at ?? '');
  const w = box.width - 2 * box.pad;
  const h = box.height - 2 * box.pad;
  const dots = sorted.map((p, i) => {
    const tx =
      t1 > t0
        ? (Date.parse(p.at) - t0) / (t1 - t0)
        : sorted.length > 1
          ? i / (sorted.length - 1)
          : 0.5;
    const ty = (p.value - yMin) / (yMax - yMin);
    return {
      x: Math.round((box.pad + tx * w) * 10) / 10,
      y: Math.round((box.pad + (1 - ty) * h) * 10) / 10,
      value: p.value,
      at: p.at,
    };
  });
  const path = dots.map((d, i) => `${i === 0 ? 'M' : 'L'}${d.x},${d.y}`).join(' ');
  return { path, dots, yMin, yMax };
}

export type Schedule = { type: 'once' } | { type: 'recurring'; everyDays: number; times: number };

/** Atamanın bir sonraki ölçüm günü (tamamlandıysa null). */
export function nextDue(createdAt: string, schedule: Schedule, done: number): Date | null {
  if (schedule.type === 'once') return done >= 1 ? null : new Date(createdAt);
  if (done >= schedule.times) return null;
  return new Date(Date.parse(createdAt) + done * schedule.everyDays * 86_400_000);
}
