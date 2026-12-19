import { supabase } from './supabase';

/** Gönderilebilir form / ölçek (en son yayınlanmış sürümüyle). */
export interface IntakeItem {
  instrumentId: string;
  versionId: string;
  name: string;
  purpose: 'assessment' | 'exercise';
}

export interface IntakePrompt {
  show: boolean;
  mode: 'ask' | 'auto' | 'off';
  items: IntakeItem[];
}

/** Randevu verildikten / istek onaylandıktan sonra pencere açılsın mı (sunucu karar verir). */
export async function intakePrompt(appointmentId: string): Promise<IntakePrompt | null> {
  const { data, error } = await supabase.rpc('intake_prompt', { p_appointment_id: appointmentId });
  if (error) return null;
  return data as IntakePrompt;
}

/** Kliniğin ve ortak kütüphanenin yayınlanmış, arşivlenmemiş form ve ölçekleri (tek sorgu). */
export async function loadInstrumentChoices(workspaceId: string): Promise<IntakeItem[]> {
  const { data } = await supabase
    .from('instruments')
    .select(
      'id, name, purpose, instrument_versions!instrument_versions_instrument_id_fkey(id, version, status)',
    )
    .is('archived_at', null)
    .or(`workspace_id.eq.${workspaceId},visibility.eq.library`)
    .order('name');
  const out: IntakeItem[] = [];
  for (const i of (data ?? []) as {
    id: string;
    name: string;
    purpose: 'assessment' | 'exercise';
    instrument_versions: { id: string; version: number; status: string }[];
  }[]) {
    const v = i.instrument_versions
      .filter((x) => x.status === 'published')
      .sort((a, b) => b.version - a.version)[0];
    if (v) out.push({ instrumentId: i.id, versionId: v.id, name: i.name, purpose: i.purpose });
  }
  return out;
}

/** Randevu isteği (danışandan uzmana ya da uzmanın önerisi). */
export interface ApptRequest {
  id: string;
  workspace_id: string;
  expert_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  requested_by: 'client' | 'expert';
  note: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  expires_at: string;
  mode: 'online' | 'in_person';
  onsite: boolean | null;
  client: { display_name: string } | null;
}

export const REQUEST_COLUMNS =
  'id, workspace_id, expert_id, client_id, starts_at, duration_min, requested_by, note, status, expires_at, mode, onsite, client:profiles!appointment_requests_client_id_fkey(display_name)';

/** Süresi dolmamış bekleyen istekler (dolan istek sorguda elenir; zamanlanmış iş yok). */
export async function loadOpenRequests(
  workspaceId: string,
  expertId: string,
): Promise<ApptRequest[]> {
  const now = new Date().toISOString();
  const { data } = await supabase
    .from('appointment_requests')
    .select(REQUEST_COLUMNS)
    .eq('workspace_id', workspaceId)
    .eq('expert_id', expertId)
    .eq('status', 'pending')
    .gt('expires_at', now)
    .gt('starts_at', now)
    .order('starts_at')
    .limit(50);
  return (data ?? []) as unknown as ApptRequest[];
}

/** Randevu kartındaki bilgi formu durumu (randevuya bağlı atamalar). */
export interface IntakeStatus {
  id: string;
  status: 'active' | 'completed' | 'cancelled';
  done_count: number | null;
  version: { instrument: { name: string } | null } | null;
  responses: { id: string }[];
}

export const INTAKE_EMBED =
  'intake:assignments!assignments_appointment_id_fkey(id, status, done_count, version:instrument_versions(instrument:instruments!instrument_versions_instrument_id_fkey(name)), responses:assessment_responses(id))';
