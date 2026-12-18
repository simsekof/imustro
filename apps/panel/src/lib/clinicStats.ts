import { supabase } from './supabase';

/** Bu haftanın (Pazartesi 00:00 – gelecek Pazartesi) sınırları, tarayıcının yerel saatiyle. */
export function weekBounds(now = new Date()): { from: Date; to: Date } {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  const to = new Date(from);
  to.setDate(to.getDate() + 7);
  return { from, to };
}

export interface ExpertWeek {
  id: string;
  name: string;
  clients: number;
  sessions: number;
  /** Uygun saatlerinin dolu kısmı, 0–100; uygun saat girilmemişse null. */
  occupancy: number | null;
  todaySessions: number;
  firstToday: string | null;
  suspended: boolean;
}

export interface ClinicWeek {
  activeClients: number;
  newClientsThisMonth: number;
  sessionsDone: number;
  sessionsAhead: number;
  experts: ExpertWeek[];
  pendingInvites: number;
  unassigned: number;
}

const minutes = (t: string) => {
  const [h = '0', m = '0'] = t.split(':');
  return Number(h) * 60 + Number(m);
};

/**
 * Klinik yöneticisinin haftalık özeti. Yalnız sayılar ve takvim kolonları çekilir
 * (not, mesaj, yanıt içeriği yok): altı küçük sorgu, paralel, tek ekranda.
 */
export async function loadClinicWeek(workspaceId: string): Promise<ClinicWeek> {
  const { from, to } = weekBounds();
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const monthStart = new Date(dayStart.getFullYear(), dayStart.getMonth(), 1);

  const [team, appts, avail, enr, inv, una] = await Promise.all([
    supabase.rpc('team_overview', { p_workspace_id: workspaceId }),
    supabase
      .from('appointments')
      .select('expert_id, starts_at, duration_min, status')
      .eq('workspace_id', workspaceId)
      .gte('starts_at', from.toISOString())
      .lt('starts_at', to.toISOString())
      .neq('status', 'cancelled')
      .limit(2000),
    supabase
      .from('expert_availability')
      .select('expert_id, start_time, end_time')
      .eq('workspace_id', workspaceId)
      .limit(1000),
    supabase
      .from('enrollments')
      .select('client_id, expert_id, status')
      .eq('workspace_id', workspaceId)
      .in('status', ['pending_intake', 'pending_payment', 'active', 'frozen'])
      .limit(5000),
    supabase
      .from('workspace_invites')
      .select('uses, max_uses, expires_at')
      .eq('workspace_id', workspaceId)
      .limit(200),
    // Hiçbir uzmana (kayıt, atama, randevu) bağlı olmayan etkin danışanlar: sunucuda sayılır.
    supabase.rpc('unassigned_clients', { p_workspace_id: workspaceId }),
  ]);
  const err = team.error ?? appts.error ?? avail.error ?? enr.error ?? inv.error ?? una.error;
  if (err) throw err;

  type Member = {
    user_id: string;
    display_name: string;
    role: string;
    status: 'active' | 'suspended';
    joined_at: string;
  };
  type Ap = { expert_id: string; starts_at: string; duration_min: number; status: string };
  type Av = { expert_id: string; start_time: string; end_time: string };
  type En = { client_id: string; expert_id: string | null; status: string };
  type Inv = { uses: number; max_uses: number | null; expires_at: string | null };

  const members = (team.data ?? []) as Member[];
  const apList = (appts.data ?? []) as Ap[];
  const avList = (avail.data ?? []) as Av[];
  const enList = (enr.data ?? []) as En[];
  const now = Date.now();

  const clients = members.filter((m) => m.role === 'client' && m.status === 'active');
  const expertRows = members.filter((m) => m.role === 'expert');

  const experts: ExpertWeek[] = expertRows.map((m) => {
    const mine = apList.filter((a) => a.expert_id === m.user_id);
    const booked = mine.reduce((s, a) => s + a.duration_min, 0);
    const open = avList
      .filter((a) => a.expert_id === m.user_id)
      .reduce((s, a) => s + (minutes(a.end_time) - minutes(a.start_time)), 0);
    const today = mine
      .filter((a) => {
        const t = new Date(a.starts_at).getTime();
        return t >= dayStart.getTime() && t < dayEnd.getTime();
      })
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    return {
      id: m.user_id,
      name: m.display_name || 'Uzman',
      clients: new Set(enList.filter((e) => e.expert_id === m.user_id).map((e) => e.client_id))
        .size,
      sessions: mine.length,
      occupancy: open > 0 ? Math.min(100, Math.round((booked / open) * 100)) : null,
      todaySessions: today.length,
      firstToday: today[0]?.starts_at ?? null,
      suspended: m.status !== 'active',
    };
  });

  return {
    activeClients: clients.length,
    newClientsThisMonth: clients.filter((c) => new Date(c.joined_at) >= monthStart).length,
    sessionsDone: apList.filter((a) => a.status === 'completed' || a.status === 'no_show').length,
    sessionsAhead: apList.filter(
      (a) => a.status === 'scheduled' && new Date(a.starts_at).getTime() >= now,
    ).length,
    experts: experts.sort((a, b) => b.sessions - a.sessions),
    pendingInvites: ((inv.data ?? []) as Inv[]).filter(
      (i) =>
        (!i.expires_at || new Date(i.expires_at).getTime() > now) &&
        (i.max_uses === null || i.uses < i.max_uses) &&
        i.uses === 0,
    ).length,
    unassigned: ((una.data ?? []) as unknown[]).length,
  };
}
