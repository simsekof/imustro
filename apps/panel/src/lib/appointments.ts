import { INTAKE_EMBED, type IntakeStatus } from './intake';
import { supabase } from './supabase';

export type ApptStatus = 'scheduled' | 'cancelled' | 'completed' | 'no_show';

export interface Appt {
  id: string;
  workspace_id: string;
  expert_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  status: ApptStatus;
  /** Yüz yüze randevuda görüntülü görüşme düğmesi çıkmaz. */
  mode: 'online' | 'in_person';
  /** Uzman klinikte mi (odası olmayan alanda boş). */
  onsite: boolean | null;
  room_id: string | null;
  room: { name: string } | null;
  client: { display_name: string } | null;
  expert: { display_name: string } | null;
  events: ApptEvent[];
  /** Görüşme öncesi gönderilen bilgi formları (randevuya bağlı atamalar). */
  intake?: IntakeStatus[];
}

export interface ApptEvent {
  kind: 'created' | 'rescheduled' | 'cancelled' | 'completed' | 'no_show';
  note: string;
  actor_id: string | null;
  old_starts_at: string | null;
  new_starts_at: string | null;
  created_at: string;
}

export const APPT_COLUMNS =
  'id, workspace_id, expert_id, client_id, starts_at, duration_min, status, mode, onsite, room_id, room:rooms(name), client:profiles!appointments_client_id_fkey(display_name), expert:profiles!appointments_expert_id_fkey(display_name), events:appointment_events(kind, note, actor_id, old_starts_at, new_starts_at, created_at), ' +
  INTAKE_EMBED;

export const STATUS_LABEL: Record<ApptStatus, string> = {
  scheduled: 'Planlandı',
  cancelled: 'İptal edildi',
  completed: 'Yapıldı',
  no_show: 'Gelmedi',
};

const dt = new Intl.DateTimeFormat('tr-TR', {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});
export const fmtWhen = (iso: string) => dt.format(new Date(iso));

/** <input type="datetime-local"> değeri ↔ ISO (tarayıcının yerel saati). */
export function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const endsAt = (a: Pick<Appt, 'starts_at' | 'duration_min'>) =>
  new Date(new Date(a.starts_at).getTime() + a.duration_min * 60_000);

/** Supabase hata mesajından kullanıcıya gösterilecek metin. */
export const errText = (e: { message: string } | null) => (e ? e.message : null);

export async function loadAppointments(filter: {
  workspaceId: string;
  clientId?: string;
  expertId?: string;
  from?: Date;
  to?: Date;
  limit?: number;
}): Promise<Appt[]> {
  let q = supabase.from('appointments').select(APPT_COLUMNS).eq('workspace_id', filter.workspaceId);
  if (filter.clientId) q = q.eq('client_id', filter.clientId);
  if (filter.expertId) q = q.eq('expert_id', filter.expertId);
  if (filter.from) q = q.gte('starts_at', filter.from.toISOString());
  if (filter.to) q = q.lt('starts_at', filter.to.toISOString());
  const { data, error } = await q.order('starts_at').limit(filter.limit ?? 200);
  if (error) throw error;
  return (data ?? []) as unknown as Appt[];
}
