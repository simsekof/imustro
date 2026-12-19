import { supabase } from './supabase';

export interface HoursRow {
  weekday: number;
  start: string;
  end: string;
}

// Kliniğin çalışma saatleri seyrek değişir: alan başına bir kez okunur (sayfa yenilenince tazelenir).
const cache = new Map<string, Promise<HoursRow[]>>();

/** Kliniğin açık saatleri; boş liste = sınır yok. */
export function loadClinicHours(ws: string, fresh = false): Promise<HoursRow[]> {
  const hit = cache.get(ws);
  if (hit && !fresh) return hit;
  const p = Promise.resolve(
    supabase.from('workspace_hours').select('hours').eq('workspace_id', ws).maybeSingle(),
  ).then(({ data }) => ((data?.hours ?? []) as HoursRow[]) ?? []);
  cache.set(ws, p);
  return p;
}

const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Günün kapalı aralıkları (dakika). Saat girilmediyse boş; o gün hiç satır yoksa bütün gün. */
export function closedRanges(
  hours: readonly HoursRow[],
  weekday: number,
  from: number,
  to: number,
): { start: number; end: number }[] {
  if (!hours.length) return [];
  const day = hours
    .filter((h) => h.weekday === weekday)
    .map((h) => ({ s: m(h.start), e: m(h.end) }))
    .sort((a, b) => a.s - b.s);
  const out: { start: number; end: number }[] = [];
  let cur = from;
  for (const r of day) {
    if (r.s > cur) out.push({ start: cur, end: Math.min(r.s, to) });
    cur = Math.max(cur, r.e);
  }
  if (cur < to) out.push({ start: cur, end: to });
  return out.filter((r) => r.end > r.start);
}

/**
 * Uzmanın yüz yüze görüşebileceği aralık kliniğin açık saatleri dışına taşıyor mu?
 * (Klinik saati girilmediyse taşma yok.)
 */
export function outsideClinic(
  hours: readonly HoursRow[],
  row: { weekday: number; start: string; end: string },
): boolean {
  if (!hours.length) return false;
  const s = m(row.start);
  const e = m(row.end);
  return !hours.some((h) => h.weekday === row.weekday && m(h.start) <= s && m(h.end) >= e);
}
