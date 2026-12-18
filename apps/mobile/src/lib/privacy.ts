import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { supabase } from './supabase';

export type ConsentKind = 'kvkk' | 'informed' | 'telehealth';

export const CONSENT_LABEL: Record<ConsentKind, string> = {
  kvkk: 'KVKK aydınlatma metni',
  informed: 'Bilgilendirilmiş onam',
  telehealth: 'Uzaktan görüşme onayı',
};

export interface PendingConsent {
  document_id: string;
  kind: ConsentKind;
  version: number;
  title: string;
  body: string;
  is_sample: boolean;
  renewed: boolean;
  /** Onaylanmadan uygulama açılmaz (ayar); değilse yalnız ilgili özellik kapanır. */
  blocking: boolean;
  accept_label: string;
}

/** Bu klinikte henüz onaylanmamış geçerli metinler (tek RPC). */
export async function loadPendingConsents(workspaceId: string): Promise<PendingConsent[]> {
  const { data, error } = await supabase.rpc('my_pending_consents', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
  return (data ?? []) as PendingConsent[];
}

export async function acceptConsents(workspaceId: string, ids: string[]) {
  const { error } = await supabase.rpc('accept_consents', {
    p_workspace_id: workspaceId,
    p_document_ids: ids,
  });
  if (error) throw error;
}

export interface MyConsent {
  kind: ConsentKind;
  title: string;
  version: number;
  accepted_at: string;
  withdrawn_at: string | null;
  is_current: boolean;
}

export async function loadMyConsents(workspaceId: string): Promise<MyConsent[]> {
  const { data } = await supabase.rpc('my_consents', { p_workspace_id: workspaceId });
  return (data ?? []) as MyConsent[];
}

export async function withdrawConsent(workspaceId: string, kind: ConsentKind) {
  const { error } = await supabase.rpc('withdraw_consent', {
    p_workspace_id: workspaceId,
    p_kind: kind,
  });
  if (error) throw error;
}

/** Verilerimi indir: sunucu tek JSON üretir, telefon paylaşma penceresini açar. */
export async function exportMyData(): Promise<void> {
  const { data, error } = await supabase.rpc('export_my_data');
  if (error) throw error;
  const file = new File(
    Paths.cache,
    `imustro-verilerim-${new Date().toISOString().slice(0, 10)}.json`,
  );
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(data, null, 2));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Bu cihazda paylaşma açılamıyor.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Verilerim' });
}

export interface Deletion {
  requested_at: string;
  scheduled_for: string;
  processed_at: string | null;
}

export async function loadDeletion(userId: string): Promise<Deletion | null> {
  const { data } = await supabase
    .from('account_deletions')
    .select('requested_at, scheduled_for, processed_at')
    .eq('user_id', userId)
    .maybeSingle();
  return (data as Deletion | null) ?? null;
}

export async function requestDeletion(): Promise<string> {
  const { data, error } = await supabase.rpc('request_account_deletion');
  if (error) {
    throw new Error(
      error.message.includes('owner_cannot_delete')
        ? 'Klinik sahibisin: önce sahipliği başka birine devretmelisin.'
        : error.message.includes('expert_has_clients')
          ? 'Önce danışanlarını başka bir uzmana devretmen ya da gelecek randevularını iptal etmen gerekiyor. Kliniğinle konuş.'
          : 'Talep alınamadı. Biraz sonra yeniden dene.',
    );
  }
  return data as string;
}

export async function cancelDeletion() {
  const { error } = await supabase.rpc('cancel_account_deletion');
  if (error) throw error;
}
