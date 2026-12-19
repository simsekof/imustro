import type { Appt } from './apptLogic';
import { supabase } from './supabase';

export * from './apptLogic';

const COLS =
  'id, workspace_id, expert_id, client_id, starts_at, duration_min, status, mode, onsite, room:rooms(name), client:profiles!appointments_client_id_fkey(display_name), expert:profiles!appointments_expert_id_fkey(display_name), events:appointment_events(kind, note, actor_id, created_at)';

/** Kendi randevuları (danışan ya da uzman olarak); RLS süzer. */
export async function loadAppointments(o: {
  as: 'client' | 'expert';
  me: string;
  from?: Date;
  to?: Date;
  clientId?: string;
  limit?: number;
}): Promise<Appt[]> {
  let q = supabase
    .from('appointments')
    .select(COLS)
    .eq(o.as === 'client' ? 'client_id' : 'expert_id', o.me);
  if (o.clientId) q = q.eq('client_id', o.clientId);
  if (o.from) q = q.gte('starts_at', o.from.toISOString());
  if (o.to) q = q.lt('starts_at', o.to.toISOString());
  const { data, error } = await q.order('starts_at').limit(o.limit ?? 100);
  if (error) throw error;
  return (data ?? []) as unknown as Appt[];
}

/** Uzmanın (ya da danışanın erteleme için) seçebileceği boş başlangıç saatleri. */
export async function loadSlots(o: {
  expertId: string;
  workspaceId: string;
  duration: number;
  from: Date;
  days?: number;
  except?: string;
  any?: boolean;
  /** Danışan randevu isterken: oda gerekiyorsa yalnız boş oda olan saatler. */
  mode?: 'online' | 'in_person';
  /** Ertelemede: randevunun kayıtlı "uzman klinikte" değeri. */
  onsite?: boolean | null;
}): Promise<string[]> {
  const ymd = `${o.from.getFullYear()}-${String(o.from.getMonth() + 1).padStart(2, '0')}-${String(o.from.getDate()).padStart(2, '0')}`;
  const { data, error } = await supabase.rpc('available_slots', {
    p_expert_id: o.expertId,
    p_workspace_id: o.workspaceId,
    p_duration: o.duration,
    p_from: ymd,
    p_days: o.days ?? 14,
    ...(o.except ? { p_except: o.except } : {}),
    p_any: !!o.any,
    ...(o.mode ? { p_mode: o.mode } : {}),
    ...(o.mode && o.onsite != null ? { p_onsite: o.onsite } : {}),
  });
  if (error) throw error;
  return (data ?? []) as string[];
}
