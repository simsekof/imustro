import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { fold } from '../lib/library';
import { supabase } from '../lib/supabase';

interface Member {
  user_id: string;
  display_name: string;
  role: string;
  status: string;
}

/**
 * Kütüphaneden danışana atama: egzersiz formu (instrument_version) ya da tek
 * egzersiz (program_version). Hatırlatma ve paylaşım ayarı formdan atamaya
 * veritabanında kopyalanır; burada yalnız danışan ve sorumlu uzman seçilir.
 */
export function AssignDialog({
  workspaceId,
  target,
  title,
  note,
  onClose,
}: {
  workspaceId: string;
  target: { instrumentVersionId: string } | { programVersionId: string };
  title: string;
  note?: string | undefined;
  onClose: () => void;
}) {
  const { session, roles } = useAuth();
  const me = session?.user.id ?? null;
  const isManager = roles.includes('owner') || roles.includes('admin');
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [experts, setExperts] = useState<{ id: string; name: string }[]>([]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [expertId, setExpertId] = useState(roles.includes('expert') ? (me ?? '') : '');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase
      .from('workspace_members')
      .select('user_id, profile:profiles(display_name)')
      .eq('workspace_id', workspaceId)
      .eq('role', 'client')
      .eq('status', 'active')
      .limit(500)
      .then(({ data }) =>
        setClients(
          (
            (data ?? []) as unknown as {
              user_id: string;
              profile: { display_name: string } | null;
            }[]
          )
            .map((r) => ({ id: r.user_id, name: r.profile?.display_name || 'Adsız danışan' }))
            .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
        ),
      );
    if (isManager)
      void supabase
        .rpc('team_overview', { p_workspace_id: workspaceId })
        .then(({ data }) =>
          setExperts(
            ((data ?? []) as Member[])
              .filter((m) => m.role === 'expert' && m.status === 'active')
              .map((m) => ({ id: m.user_id, name: m.display_name })),
          ),
        );
  }, [workspaceId, isManager]);

  const shown = useMemo(() => {
    const s = fold(q.trim());
    return s ? clients.filter((c) => fold(c.name).includes(s)) : clients;
  }, [clients, q]);

  function toggle(id: string) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  async function assign() {
    if (picked.size === 0) return setMsg({ kind: 'error', text: 'En az bir danışan seçin.' });
    setBusy(true);
    const rows = [...picked].map((clientId) => ({
      workspace_id: workspaceId,
      client_id: clientId,
      expert_id: expertId || null,
      created_by: me,
      ...('instrumentVersionId' in target
        ? {
            instrument_version_id: target.instrumentVersionId,
            // Form süreklidir: danışan her gün ya da istediği sıklıkta doldurur.
            schedule: { type: 'recurring', everyDays: 1, times: 52 },
          }
        : { program_version_id: target.programVersionId }),
    }));
    const { error } = await supabase.from('assignments').insert(rows);
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Atanamadı: ${error.message}` });
    setMsg({ kind: 'ok', text: `${rows.length} danışana atandı. Uygulamada görecekler.` });
    setPicked(new Set());
  }

  return (
    <div className="dialog-backdrop">
      <dialog
        open
        className="dialog card stack"
        aria-label={`${title}: danışana ata`}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <div className="row">
          <h2 className="grow">Danışana ata: {title}</h2>
          <button type="button" className="link" onClick={onClose}>
            Kapat
          </button>
        </div>
        {note && <p className="muted">{note}</p>}
        <input placeholder="Danışan ara" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="pick-list">
          {shown.length === 0 && <p className="muted">Danışan bulunamadı.</p>}
          {shown.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
              {c.name}
            </label>
          ))}
        </div>
        {isManager && (
          <label>
            Sorumlu uzman
            <select value={expertId} onChange={(e) => setExpertId(e.target.value)}>
              <option value="">Seçilmedi</option>
              {experts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row">
          <button type="button" disabled={busy || picked.size === 0} onClick={() => void assign()}>
            {picked.size > 1 ? `${picked.size} danışana ata` : 'Ata'}
          </button>
          {msg && <span className={msg.kind}>{msg.text}</span>}
        </div>
      </dialog>
    </div>
  );
}
