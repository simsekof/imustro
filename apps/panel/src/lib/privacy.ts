import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type ConsentKind = 'kvkk' | 'informed' | 'telehealth';
export const CONSENT_KINDS: readonly ConsentKind[] = ['kvkk', 'informed', 'telehealth'];

export const CONSENT_LABEL: Record<ConsentKind, string> = {
  kvkk: 'KVKK aydınlatma metni',
  informed: 'Bilgilendirilmiş onam',
  telehealth: 'Uzaktan görüşme onayı',
};

export interface ConsentDoc {
  id: string;
  workspace_id: string | null;
  kind: ConsentKind;
  version: number;
  title: string;
  body: string;
  is_sample: boolean;
  accept_label: string | null;
  created_at: string;
}

/** Bu klinikte görülebilen tüm sürümler (kliniğin + platformun), yeniden eskiye. */
export async function loadConsentDocs(workspaceId: string): Promise<ConsentDoc[]> {
  const { data, error } = await supabase
    .from('consent_documents')
    .select('id, workspace_id, kind, version, title, body, is_sample, accept_label, created_at')
    .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
    .order('version', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ConsentDoc[];
}

/** Geçerli metin: kliniğin en yeni sürümü, yoksa platformunki (SQL current_consent_doc ile aynı kural). */
export function currentDoc(
  docs: ConsentDoc[],
  kind: ConsentKind,
  workspaceId: string | null,
): ConsentDoc | undefined {
  const own = workspaceId
    ? docs.filter((d) => d.kind === kind && d.workspace_id === workspaceId)
    : [];
  const pool = own.length ? own : docs.filter((d) => d.kind === kind && d.workspace_id === null);
  return pool.reduce<ConsentDoc | undefined>(
    (a, d) => (!a || d.version > a.version ? d : a),
    undefined,
  );
}

export interface ClientPrivacy {
  consents: {
    kind: ConsentKind;
    title: string;
    version: number;
    accepted_at: string | null;
    withdrawn_at: string | null;
  }[];
  deletion: { requested_at: string; scheduled_for: string; processed_at: string | null } | null;
  deleted_at: string | null;
}

export function useClientPrivacy(workspaceId: string, clientId: string): ClientPrivacy | null {
  const [data, setData] = useState<ClientPrivacy | null>(null);
  useEffect(() => {
    let alive = true;
    void supabase
      .rpc('client_privacy', { p_workspace_id: workspaceId, p_client_id: clientId })
      .then(({ data }) => {
        if (alive) setData((data as ClientPrivacy | null) ?? null);
      });
    return () => {
      alive = false;
    };
  }, [workspaceId, clientId]);
  return data;
}
