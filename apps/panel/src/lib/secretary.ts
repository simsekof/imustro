import { supabase } from './supabase';

/**
 * Sekreter ve yönetici panosu: yalnız sunucunun güvenli işlevleri (agenda_board,
 * board_requests, secretary_clients, secretary_home). Hiçbiri not, yanıt ya da
 * terapi bilgisi döndürmez; sekreterin tablolara doğrudan okuma izni yoktur.
 */

export const SECRETARY_PERMS = [
  'cancel',
  'requests',
  'clients',
  'phone',
  'intake',
  'availability',
  'payments',
] as const;
export type SecretaryPerm = (typeof SECRETARY_PERMS)[number];
/** Kapalı olanlar false; yazılmayan anahtar açık sayılır (ödemeler ve uygun saatler hariç: varsayılan kapalı). */
export type Perms = Partial<Record<SecretaryPerm, boolean>>;

export const PERM_LABEL: Record<SecretaryPerm, { title: string; hint?: string }> = {
  cancel: { title: 'Randevu iptal et' },
  requests: { title: 'Randevu isteklerini yanıtla' },
  clients: { title: 'Yeni danışan ekle ve davet et', hint: 'Telefon numarasını düzeltmek de' },
  phone: { title: 'Telefon numarasını gör' },
  intake: { title: 'Görüşme öncesi formu gönder', hint: 'Yanıtları göremez' },
  availability: { title: 'Uzmanın uygun saatlerini ve izin günlerini düzenle' },
  payments: { title: 'Ödeme işaretle', hint: 'Tutar ve ödendi/bekliyor (varsayılan kapalı)' },
};
/** Uzmanın kendi randevuları için kapatabildikleri (danışan ekleme klinik düzeyinde). */
export const EXPERT_LIMIT_PERMS: readonly SecretaryPerm[] = [
  'cancel',
  'requests',
  'phone',
  'intake',
  'availability',
  'payments',
];

/** Sunucudaki internal.secretary_perm_default ile aynı: ödemeler ve uygun saatler varsayılan kapalı. */
export const PERM_DEFAULT_OFF: readonly SecretaryPerm[] = ['payments', 'availability'];
export const can = (perms: Perms | undefined, p: SecretaryPerm) =>
  perms?.[p] ?? !PERM_DEFAULT_OFF.includes(p);

export interface Room {
  id: string;
  name: string;
  note: string;
  hours: { weekday: number; start: string; end: string }[];
  active: boolean;
}

export interface BoardExpert {
  id: string;
  name: string;
  durations: number[];
  roomId: string | null;
  /** Çevrim içi görüşmelerde varsayılan olarak klinikte mi? */
  onsite: boolean;
  limits: Perms;
}

export interface BoardHome {
  role: 'manager' | 'secretary';
  /** Sekreterin gizlilik taahhüdü (yöneticide hep true). */
  accepted: boolean;
  perms: Perms;
  buffer: number;
  experts: BoardExpert[];
  rooms: Room[];
}

export async function loadBoardHome(ws: string): Promise<BoardHome> {
  const { data, error } = await supabase.rpc('secretary_home', { p_workspace_id: ws });
  if (error) throw error;
  return data as BoardHome;
}

export type IntakeState = 'none' | 'pending' | 'done';

export interface BoardAppt {
  id: string;
  expert_id: string;
  client_id: string;
  client_name: string | null;
  starts_at: string;
  duration_min: number;
  status: 'scheduled' | 'cancelled' | 'completed' | 'no_show';
  mode: 'online' | 'in_person';
  onsite: boolean | null;
  room_id: string | null;
  phone: string | null;
  intake: IntakeState;
  created_by_name: string | null;
  created_at: string;
  updated_by_name: string | null;
  updated_at: string;
}

export async function loadBoard(ws: string, from: Date, to: Date): Promise<BoardAppt[]> {
  const { data, error } = await supabase.rpc('agenda_board', {
    p_workspace_id: ws,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  if (error) throw error;
  return (data ?? []) as BoardAppt[];
}

export interface BoardRequest {
  id: string;
  expert_id: string;
  client_id: string;
  client_name: string | null;
  starts_at: string;
  duration_min: number;
  requested_by: 'client' | 'expert';
  expires_at: string;
  mode: 'online' | 'in_person';
  room_id: string | null;
}

export async function loadBoardRequests(ws: string): Promise<BoardRequest[]> {
  const { data, error } = await supabase.rpc('board_requests', { p_workspace_id: ws });
  if (error) throw error;
  return (data ?? []) as BoardRequest[];
}

export interface DeskClient {
  client_id: string;
  name: string | null;
  experts: { id: string; name: string | null }[];
  next_at: string | null;
  intake: IntakeState;
  phone: string | null;
}

export async function loadDeskClients(ws: string, query = ''): Promise<DeskClient[]> {
  const { data, error } = await supabase.rpc('secretary_clients', {
    p_workspace_id: ws,
    p_query: query,
  });
  if (error) throw error;
  return (data ?? []) as DeskClient[];
}

export const INTAKE_LABEL: Record<IntakeState, { text: string; tone: string }> = {
  none: { text: 'Gönderilmedi', tone: 'grey' },
  pending: { text: 'Bekliyor', tone: 'yellow' },
  done: { text: 'Dolduruldu', tone: '' },
};

/** "Yüz yüze · Oda 1", "Çevrim içi · klinikten · Oda 2", "Çevrim içi · dışarıdan". */
export function placeText(
  a: { mode: 'online' | 'in_person'; onsite: boolean | null; room_id: string | null },
  roomName: (id: string) => string | undefined,
  roomsOn: boolean,
): string {
  const parts = [a.mode === 'in_person' ? 'Yüz yüze' : 'Çevrim içi'];
  if (roomsOn && a.mode === 'online') parts.push(a.onsite ? 'klinikten' : 'dışarıdan');
  const needs = roomsOn && (a.mode === 'in_person' || !!a.onsite);
  if (a.room_id) parts.push(roomName(a.room_id) ?? 'Oda');
  else if (needs) parts.push('Oda seçilmedi');
  return parts.join(' · ');
}

/** Açık saatleri kısa metne çevirir: "Pzt–Cum 09:00–20:00". */
const DAY = ['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export function hoursText(hours: Room['hours']): string {
  if (!hours.length) return 'Her zaman açık';
  const groups = new Map<string, number[]>();
  for (const h of hours) {
    const k = `${h.start}–${h.end}`;
    groups.set(k, [...(groups.get(k) ?? []), h.weekday]);
  }
  return [...groups.entries()]
    .map(([range, days]) => {
      const d = [...days].sort((x, y) => x - y);
      const consecutive = d.every((v, i) => i === 0 || v === (d[i - 1] ?? 0) + 1);
      const label =
        d.length > 2 && consecutive
          ? `${DAY[d[0] ?? 1]}–${DAY[d[d.length - 1] ?? 1]}`
          : d.map((x) => DAY[x]).join(', ');
      return `${label} ${range}`;
    })
    .join(' · ');
}

/** Uzman sütunlarına sabit, yumuşak renk (aynı uzman hep aynı renk). */
const TONES = ['#fdeeb9', '#dbe7f8', '#efe2f7', '#dfeee6', '#fbe3cf', '#e3eef5', '#f6e1e6'];
export function expertTone(ids: readonly string[], id: string): string {
  const i = ids.indexOf(id);
  return TONES[Math.max(i, 0) % TONES.length] ?? '#eee';
}

export const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
