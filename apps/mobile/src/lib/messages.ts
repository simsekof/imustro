/**
 * Danışan ↔ kendi uzmanı yazışması. Anlık bağlantı yok (maliyet): ekran
 * açılınca, gönderince ve aşağı çekince okunur. Yönetici içeriği göremez (RLS).
 */
import { supabase } from './supabase';

export interface Msg {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface Conv {
  otherId: string;
  workspaceId: string;
  name: string;
  last: string;
  at: string;
  unread: number;
}

export const MSG_NOTE = 'Mesajlar anlık takip edilmez. Acil durumda 112’yi arayın.';

/** Konuşma listesi. Danışan: uzmanları (mesaj olmasa da); uzman: yazıştığı danışanlar. */
export async function loadConversations(as: 'client' | 'expert', me: string): Promise<Conv[]> {
  const other = as === 'client' ? 'expert' : 'client';
  const { data, error } = await supabase
    .from('messages')
    .select(
      `workspace_id, client_id, expert_id, sender_id, body, created_at, read_at, other:profiles!messages_${other}_id_fkey(display_name)`,
    )
    .eq(as === 'client' ? 'client_id' : 'expert_id', me)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  const m = new Map<string, Conv>();
  for (const r of (data ?? []) as unknown as {
    workspace_id: string;
    client_id: string;
    expert_id: string;
    sender_id: string;
    body: string;
    created_at: string;
    read_at: string | null;
    other: { display_name: string } | null;
  }[]) {
    const id = as === 'client' ? r.expert_id : r.client_id;
    const c = m.get(id) ?? {
      otherId: id,
      workspaceId: r.workspace_id,
      name: r.other?.display_name || (as === 'client' ? 'Uzmanım' : 'Danışan'),
      last: r.body,
      at: r.created_at,
      unread: 0,
    };
    if (r.sender_id !== me && !r.read_at) c.unread++;
    m.set(id, c);
  }
  if (as === 'client') {
    const { data: ex } = await supabase.rpc('my_experts');
    for (const e of (ex ?? []) as {
      workspace_id: string;
      expert_id: string;
      display_name: string;
    }[])
      if (!m.has(e.expert_id))
        m.set(e.expert_id, {
          otherId: e.expert_id,
          workspaceId: e.workspace_id,
          name: e.display_name || 'Uzmanım',
          last: '',
          at: '',
          unread: 0,
        });
  }
  return [...m.values()];
}

export async function loadThread(
  as: 'client' | 'expert',
  me: string,
  other: string,
): Promise<Msg[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, sender_id, body, created_at, read_at')
    .eq('client_id', as === 'client' ? me : other)
    .eq('expert_id', as === 'client' ? other : me)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const list = ((data ?? []) as Msg[]).reverse();
  if (list.some((x) => x.sender_id !== me && !x.read_at))
    await supabase.rpc('mark_messages_read', { p_other_id: other });
  return list;
}

export async function sendMessage(workspaceId: string, other: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('send_message', {
    p_workspace_id: workspaceId,
    p_other_id: other,
    p_body: body,
  });
  if (error) throw error;
}

/** Okunmamış mesaj sayısı (sekme rozeti; tek sayım sorgusu). */
export async function unreadCount(me: string): Promise<number> {
  const { count } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .neq('sender_id', me)
    .is('read_at', null);
  return count ?? 0;
}
