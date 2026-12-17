import { type AlertHit, describeHits, isMoodKey, MOOD_CATALOG } from '@imustro/shared';
import { supabase } from './supabase';

export interface ActivityItem {
  key: string;
  kind: 'assessment' | 'exercise' | 'mood' | 'alert';
  at: string;
  clientId: string;
  clientName: string;
  title: string;
  detail?: string;
  /** Yanıt sayfası (ölçek ve egzersiz için). */
  href?: string;
}

/**
 * Danışanlardan gelenler: paylaşılmış ölçek/egzersiz yanıtları, paylaşılmış
 * duygu notları ve kural uyarıları. Süzme RLS'te: paylaşılmayan hiçbir şey
 * (sayısı da) gelmez. Üç küçük sorgu, paralel.
 */
export async function loadActivity(o: {
  workspaceId: string;
  clientId?: string;
  since: Date;
  limit?: number;
}): Promise<ActivityItem[]> {
  const lim = o.limit ?? 40;
  let r = supabase
    .from('assessment_responses')
    .select(
      'id, client_id, submitted_at, shared, client:profiles!assessment_responses_client_id_fkey(display_name), instrument:instruments(name, purpose)',
    )
    .eq('workspace_id', o.workspaceId)
    .eq('shared', true)
    .gte('submitted_at', o.since.toISOString())
    .order('submitted_at', { ascending: false })
    .limit(lim);
  let m = supabase
    .from('mood_entries')
    .select(
      'id, client_id, mood, note, created_at, client:profiles!mood_entries_client_id_fkey(display_name)',
    )
    .eq('workspace_id', o.workspaceId)
    .eq('shared', true)
    .gte('created_at', o.since.toISOString())
    .order('created_at', { ascending: false })
    .limit(lim);
  let j = supabase
    .from('journey_events')
    .select(
      'id, at, payload, enrollment:enrollments!inner(client_id, workspace_id, client:profiles!enrollments_client_id_fkey(display_name))',
    )
    .eq('type', 'expert.alert')
    .eq('enrollment.workspace_id', o.workspaceId)
    .gte('at', o.since.toISOString())
    .order('at', { ascending: false })
    .limit(lim);
  // Ölçeğe özel uyarı puanını aşan doldurmalar (danışan göremez; RLS).
  let al = supabase
    .from('assessment_alerts')
    .select(
      'response_id, client_id, created_at, hits, client:profiles!assessment_alerts_client_id_fkey(display_name), instrument:instruments(name)',
    )
    .eq('workspace_id', o.workspaceId)
    .gte('created_at', o.since.toISOString())
    .order('created_at', { ascending: false })
    .limit(lim);
  if (o.clientId) {
    al = al.eq('client_id', o.clientId);
    r = r.eq('client_id', o.clientId);
    m = m.eq('client_id', o.clientId);
    j = j.eq('enrollment.client_id', o.clientId);
  }
  const [ra, ma, ja, aa] = await Promise.all([r, m, j, al]);
  type A = {
    response_id: string;
    client_id: string;
    created_at: string;
    hits: AlertHit[];
    client: { display_name: string } | null;
    instrument: { name: string } | null;
  };
  const alerts = (aa.data ?? []) as unknown as A[];
  // Aynı doldurma hem ölçek uyarı puanını hem bir program kuralını tetiklediyse tek uyarı.
  const alerted = new Set(alerts.map((x) => x.response_id));
  type R = {
    id: string;
    client_id: string;
    submitted_at: string;
    client: { display_name: string } | null;
    instrument: { name: string; purpose: 'assessment' | 'exercise' } | null;
  };
  type M = {
    id: string;
    client_id: string;
    mood: string;
    note: string;
    created_at: string;
    client: { display_name: string } | null;
  };
  type J = {
    id: number;
    at: string;
    payload: { severity?: string; responseId?: string };
    enrollment: { client_id: string; client: { display_name: string } | null };
  };
  const out: ActivityItem[] = [
    ...((ra.data ?? []) as unknown as R[]).map((x) => ({
      key: `r${x.id}`,
      kind: (x.instrument?.purpose === 'exercise'
        ? 'exercise'
        : 'assessment') as ActivityItem['kind'],
      at: x.submitted_at,
      clientId: x.client_id,
      clientName: x.client?.display_name || 'Danışan',
      title: x.instrument?.name ?? 'Form',
      href: `/danisanlar/${x.client_id}/yanit/${x.id}`,
    })),
    ...((ma.data ?? []) as unknown as M[]).map((x) => {
      const mood = isMoodKey(x.mood) ? MOOD_CATALOG[x.mood] : null;
      return {
        key: `m${x.id}`,
        kind: 'mood' as const,
        at: x.created_at,
        clientId: x.client_id,
        clientName: x.client?.display_name || 'Danışan',
        title: mood ? `${mood.emoji} ${mood.label}` : x.mood,
        detail: x.note,
      };
    }),
    ...((ja.data ?? []) as unknown as J[])
      .filter((x) => !x.payload.responseId || !alerted.has(x.payload.responseId))
      .map((x) => ({
        key: `j${x.id}`,
        kind: 'alert' as const,
        at: x.at,
        clientId: x.enrollment.client_id,
        clientName: x.enrollment.client?.display_name || 'Danışan',
        title: 'Ölçek sonucu bir uyarı kuralını tetikledi',
        ...(x.payload.responseId
          ? { href: `/danisanlar/${x.enrollment.client_id}/yanit/${x.payload.responseId}` }
          : {}),
      })),
    ...alerts.map((x) => ({
      key: `a${x.response_id}`,
      kind: 'alert' as const,
      at: x.created_at,
      clientId: x.client_id,
      clientName: x.client?.display_name || 'Danışan',
      title: `${x.instrument?.name ?? 'Ölçek'}: ${describeHits(x.hits)}`,
      href: `/danisanlar/${x.client_id}/yanit/${x.response_id}`,
    })),
  ];
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, lim);
}

export const ACTIVITY_LABEL: Record<ActivityItem['kind'], string> = {
  assessment: 'Ölçek',
  exercise: 'Egzersiz / ödev',
  mood: 'Duygu notu',
  alert: 'Uyarı',
};

export interface OverdueItem {
  assignmentId: string;
  clientId: string;
  clientName: string;
  instrumentName: string;
  daysLate: number;
}

/** Uzmanın sırası geçmiş ölçekleri (gecikme eşiği ayarlardan: assessments.overdue_days). */
export async function loadOverdue(workspaceId: string): Promise<OverdueItem[]> {
  const { data } = await supabase.rpc('overdue_assessments', { p_workspace_id: workspaceId });
  return (
    (data ?? []) as {
      assignment_id: string;
      client_id: string;
      client_name: string;
      instrument_name: string;
      days_late: number;
    }[]
  ).map((x) => ({
    assignmentId: x.assignment_id,
    clientId: x.client_id,
    clientName: x.client_name || 'Danışan',
    instrumentName: x.instrument_name,
    daysLate: x.days_late,
  }));
}
