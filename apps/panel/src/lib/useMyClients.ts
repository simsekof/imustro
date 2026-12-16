import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Görülebilen danışanlar (yönetici: hepsi, uzman: kendi danışanları; süzme RLS'te). */
export function useMyClients(workspaceId: string | null): { id: string; name: string }[] {
  const [rows, setRows] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!workspaceId) return;
    void supabase
      .from('workspace_members')
      .select('user_id, profile:profiles(display_name)')
      .eq('workspace_id', workspaceId)
      .eq('role', 'client')
      .eq('status', 'active')
      .limit(500)
      .then(({ data }) =>
        setRows(
          (
            (data ?? []) as unknown as {
              user_id: string;
              profile: { display_name: string } | null;
            }[]
          )
            .map((r) => ({ id: r.user_id, name: r.profile?.display_name || 'Danışan' }))
            .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
        ),
      );
  }, [workspaceId]);
  return rows;
}
