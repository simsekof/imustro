import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

interface ArchivedRow {
  id: string;
  name: string;
  archived_at: string;
  type: 'program' | 'form' | 'instrument';
}

/**
 * Arşivlenen (danışanlarca kullanıldığı için silinemeyen) içerikler ve
 * "Geri al". what: kütüphane (programlar + formlar) ya da ölçekler.
 */
export function ArchivedList({
  workspaceId,
  what,
  onRestored,
}: {
  workspaceId: string;
  what: 'library' | 'scales';
  onRestored: () => void;
}) {
  const [rows, setRows] = useState<ArchivedRow[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const inst = supabase
      .from('instruments')
      .select('id, name, archived_at')
      .eq('workspace_id', workspaceId)
      .eq('purpose', what === 'library' ? 'exercise' : 'assessment')
      .not('archived_at', 'is', null);
    const progs =
      what === 'library'
        ? supabase
            .from('programs')
            .select('id, name, archived_at')
            .eq('workspace_id', workspaceId)
            .not('archived_at', 'is', null)
        : null;
    const [i, p] = await Promise.all([inst, progs]);
    if (i.error) return setMsg(i.error.message);
    type R = { id: string; name: string; archived_at: string };
    const out: ArchivedRow[] = [
      ...((p?.data ?? []) as R[]).map((r) => ({ ...r, type: 'program' as const })),
      ...((i.data ?? []) as R[]).map((r) => ({
        ...r,
        type: what === 'library' ? ('form' as const) : ('instrument' as const),
      })),
    ].sort((a, b) => b.archived_at.localeCompare(a.archived_at));
    setRows(out);
  }, [workspaceId, what]);

  useEffect(() => {
    void load();
  }, [load]);

  async function restore(r: ArchivedRow) {
    setMsg(null);
    const { error } = await supabase.rpc('restore_library_item', {
      p_item_type: r.type,
      p_id: r.id,
    });
    if (error) return setMsg(error.message);
    await load();
    onRestored();
  }

  return (
    <div className="card stack tight">
      <h2>Arşiv</h2>
      <p className="muted small">
        Danışanlarca kullanılmış içerik silinince buraya gelir: yeni atama yapılamaz, danışanların
        mevcut kayıtları korunur. İstediğiniz zaman geri alabilirsiniz.
      </p>
      {msg && <p className="error">{msg}</p>}
      {rows === null ? (
        <p className="muted">Yükleniyor…</p>
      ) : rows.length === 0 ? (
        <p className="muted">Arşiv boş.</p>
      ) : (
        <ul className="plain-list">
          {rows.map((r) => (
            <li key={`${r.type}-${r.id}`} className="row between">
              <span>
                {r.name}{' '}
                <small className="muted">
                  · {new Date(r.archived_at).toLocaleDateString('tr-TR')} tarihinde arşivlendi
                </small>
              </span>
              <button type="button" className="link" onClick={() => void restore(r)}>
                Geri al
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
