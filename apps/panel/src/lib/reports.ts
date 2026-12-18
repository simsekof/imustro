/** Rapor hesapları: saf yardımcılar (testlenebilir; Supabase'e dokunmaz). */

export interface ExpertReport {
  expert_id: string;
  name: string;
  available_min: number;
  booked_min: number;
  completed: number;
  no_show: number;
  cancelled: number;
  scheduled: number;
  clients: number;
  paid_kurus: number;
  pending_kurus: number;
}

export interface Totals {
  completed: number;
  noShow: number;
  cancelled: number;
  scheduled: number;
  /** Doluluk 0–100 (uygun saat yoksa null). */
  occupancy: number | null;
  /** Gelmedi oranı: gelmedi / (yapıldı + gelmedi), 0–100. */
  noShowRate: number | null;
  /** İptal oranı: iptal / tüm randevular, 0–100. */
  cancelRate: number | null;
  paid: number;
  pending: number;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

export function occupancy(r: Pick<ExpertReport, 'available_min' | 'booked_min'>): number | null {
  return r.available_min > 0 ? Math.min(100, pct(r.booked_min, r.available_min) ?? 0) : null;
}

export function totals(rows: readonly ExpertReport[]): Totals {
  const s = (k: keyof ExpertReport) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  const completed = s('completed');
  const noShow = s('no_show');
  const cancelled = s('cancelled');
  const scheduled = s('scheduled');
  const avail = s('available_min');
  return {
    completed,
    noShow,
    cancelled,
    scheduled,
    occupancy: avail > 0 ? Math.min(100, pct(s('booked_min'), avail) ?? 0) : null,
    noShowRate: pct(noShow, completed + noShow),
    cancelRate: pct(cancelled, completed + noShow + cancelled + scheduled),
    paid: s('paid_kurus'),
    pending: s('pending_kurus'),
  };
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export type RangeKey = 'this_month' | 'last_month' | 'last_3' | 'this_year';
export const RANGE_LABEL: Record<RangeKey, string> = {
  this_month: 'Bu ay',
  last_month: 'Geçen ay',
  last_3: 'Son 3 ay',
  this_year: 'Bu yıl',
};

/** Hazır aralık → [ilk gün, son gün] (yerel tarih, 'YYYY-AA-GG'). */
export function rangeOf(k: RangeKey, now = new Date()): [string, string] {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (k) {
    case 'this_month':
      return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))];
    case 'last_month':
      return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
    case 'last_3':
      return [ymd(new Date(y, m - 2, 1)), ymd(new Date(y, m + 1, 0))];
    case 'this_year':
      return [ymd(new Date(y, 0, 1)), ymd(new Date(y, 11, 31))];
  }
}
