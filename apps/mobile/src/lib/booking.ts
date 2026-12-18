/**
 * Danışanın kendi uzmanından randevu istemesi ve istek yanıtları.
 * Kurallar (mod, en erken / en geç, açık istek sınırı) sunucuda denetlenir;
 * burada yalnız ekranı çizmek için okunur. Süresi dolan istek sorguda elenir.
 */
import { supabase } from './supabase';

export interface BookingRules {
  mode: 'approval' | 'direct' | 'off';
  minHours: number;
  maxDays: number;
  maxOpen: number;
  requestHours: number;
  durations: number[];
  hasHours: boolean;
}

export interface BookingOption {
  workspace_id: string;
  expert_id: string;
  display_name: string;
  rules: BookingRules;
}

export async function loadBookingOptions(): Promise<BookingOption[]> {
  const { data, error } = await supabase.rpc('my_booking_options');
  if (error) throw error;
  return (data ?? []) as BookingOption[];
}

export interface ApptRequest {
  id: string;
  workspace_id: string;
  expert_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  requested_by: 'client' | 'expert';
  note: string;
  expires_at: string;
  client: { display_name: string } | null;
  expert: { display_name: string } | null;
}

const COLS =
  'id, workspace_id, expert_id, client_id, starts_at, duration_min, requested_by, note, expires_at, client:profiles!appointment_requests_client_id_fkey(display_name), expert:profiles!appointment_requests_expert_id_fkey(display_name)';

/** Bekleyen, süresi dolmamış istekler (danışan ya da uzman olarak). */
export async function loadOpenRequests(
  as: 'client' | 'expert',
  me: string,
): Promise<ApptRequest[]> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('appointment_requests')
    .select(COLS)
    .eq(as === 'client' ? 'client_id' : 'expert_id', me)
    .eq('status', 'pending')
    .gt('expires_at', now)
    .gt('starts_at', now)
    .order('starts_at')
    .limit(50);
  if (error) throw error;
  return (data ?? []) as unknown as ApptRequest[];
}

export async function requestAppointment(o: {
  workspaceId: string;
  expertId: string;
  startsAt: string;
  duration: number;
  note: string;
  mode: 'online' | 'in_person';
}): Promise<{ kind: 'request' | 'appointment'; id: string }> {
  const { data, error } = await supabase.rpc('request_appointment', {
    p_workspace_id: o.workspaceId,
    p_expert_id: o.expertId,
    p_starts_at: o.startsAt,
    p_duration: o.duration,
    p_note: o.note,
    p_mode: o.mode,
  });
  if (error) throw error;
  return data as { kind: 'request' | 'appointment'; id: string };
}

/** Kabulde oluşan randevunun kimliği, retde null döner. */
export async function respondRequest(
  id: string,
  accept: boolean,
  note = '',
): Promise<string | null> {
  const { data, error } = await supabase.rpc('respond_appointment_request', {
    p_id: id,
    p_accept: accept,
    p_note: note,
  });
  if (error) throw error;
  return (data as string | null) ?? null;
}

export async function proposeOtherTime(id: string, startsAt: string, note: string) {
  const { error } = await supabase.rpc('propose_other_time', {
    p_id: id,
    p_starts_at: startsAt,
    p_note: note,
  });
  if (error) throw error;
}

export async function withdrawRequest(id: string) {
  const { error } = await supabase.rpc('withdraw_appointment_request', { p_id: id });
  if (error) throw error;
}

/** Uzmanın randevudan sonra gönderebileceği formlar (sunucu "sor" modunda ve ilk randevuda gösterir). */
export interface IntakeItem {
  instrumentId: string;
  versionId: string;
  name: string;
  purpose: 'assessment' | 'exercise';
}

export async function intakePrompt(
  appointmentId: string,
): Promise<{ show: boolean; items: IntakeItem[] } | null> {
  const { data, error } = await supabase.rpc('intake_prompt', { p_appointment_id: appointmentId });
  if (error) return null;
  return data as { show: boolean; items: IntakeItem[] };
}

export async function sendIntake(appointmentId: string, versionIds: string[]): Promise<number> {
  const { data, error } = await supabase.rpc('send_intake', {
    p_appointment_id: appointmentId,
    p_version_ids: versionIds,
  });
  if (error) throw error;
  return (data as number) ?? 0;
}

/** İsteğin süre dolumu: "3 sa içinde yanıtlanmazsa düşer" gibi kısa metin. */
export function expiresText(iso: string, now = new Date()): string {
  const h = Math.max(0, Math.round((new Date(iso).getTime() - now.getTime()) / 3_600_000));
  return h < 1
    ? 'bir saatten az kaldı'
    : h < 48
      ? `${h} saat kaldı`
      : `${Math.round(h / 24)} gün kaldı`;
}
