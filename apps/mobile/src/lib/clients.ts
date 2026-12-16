import { supabase } from './supabase';

/** Görülebilen danışanlar (uzman: kendi danışanları; RLS süzer). */
export async function loadMyClients(workspaceId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('user_id, profile:profiles(display_name)')
    .eq('workspace_id', workspaceId)
    .eq('role', 'client')
    .eq('status', 'active')
    .limit(500);
  if (error) throw error;
  return (
    (data ?? []) as unknown as { user_id: string; profile: { display_name: string } | null }[]
  )
    .map((r) => ({ id: r.user_id, name: r.profile?.display_name || 'Danışan' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}
