import { useCallback, useEffect, useState } from 'react';
import { fmtDate } from '../lib/labels';
import { can, PERM_LABEL, type Perms, SECRETARY_PERMS } from '../lib/secretary';
import { supabase } from '../lib/supabase';
import { Avatar } from './ui';

interface Scope {
  secretary_id: string;
  all_experts: boolean;
  expert_ids: string[];
  perms: Perms;
  confidentiality_at: string | null;
}

/**
 * Yönetici: her sekreterin hangi uzmanlara baktığı ve neler yapabildiği.
 * Randevu verme ve erteleme her zaman açıktır; diğerleri tek tek kapatılır.
 * Kurallar sunucuda da uygulanır (set_secretary_scope, secretary_can).
 */
export function SecretaryScopes({
  workspaceId,
  secretaries,
  experts,
}: {
  workspaceId: string;
  secretaries: { id: string; name: string }[];
  experts: { id: string; name: string }[];
}) {
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    void supabase
      .from('secretary_scopes')
      .select('secretary_id, all_experts, expert_ids, perms, confidentiality_at')
      .eq('workspace_id', workspaceId)
      .then(({ data }) => setScopes((data ?? []) as Scope[]));
  }, [workspaceId]);
  useEffect(load, [load]);

  if (!secretaries.length) return null;

  async function save(s: Scope) {
    const { error } = await supabase.rpc('set_secretary_scope', {
      p_workspace_id: workspaceId,
      p_secretary_id: s.secretary_id,
      p_all: s.all_experts,
      p_expert_ids: s.all_experts ? [] : s.expert_ids,
      p_perms: s.perms,
    });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi.' });
    load();
  }

  return (
    <div className="card stack">
      <strong>Sekreterler</strong>
      <p className="muted" style={{ margin: 0 }}>
        Sekreter takvimi yönetir; notları, form yanıtlarını, ölçekleri, Duygu Kartlarını ve
        mesajları göremez, görüşmelere katılamaz.
      </p>
      {secretaries.map((p) => {
        const s = scopes.find((x) => x.secretary_id === p.id);
        if (!s) return null;
        const set = (patch: Partial<Scope>) =>
          setScopes((all) => all.map((x) => (x.secretary_id === p.id ? { ...x, ...patch } : x)));
        const covered = s.all_experts
          ? 'Tüm uzmanlar'
          : experts
              .filter((e) => s.expert_ids.includes(e.id))
              .map((e) => e.name)
              .join(', ') || 'Hiçbir uzman';
        return (
          <div key={p.id} className="stack tight list-row">
            <div className="row">
              <Avatar name={p.name} id={p.id} size="sm" />
              <div className="grow">
                <b>{p.name}</b>
                <div className="muted">
                  {covered}
                  {s.confidentiality_at
                    ? ` · gizlilik taahhüdü ${fmtDate(s.confidentiality_at)}`
                    : ' · gizlilik taahhüdü bekleniyor'}
                </div>
              </div>
              <button
                type="button"
                className="link"
                onClick={() => setOpen(open === p.id ? null : p.id)}
              >
                {open === p.id ? 'Kapat' : 'Yetkiler'}
              </button>
            </div>
            {open === p.id && (
              <div className="two-col">
                <div className="stack tight">
                  <b>Hangi uzmanlara bakıyor?</b>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={s.all_experts}
                      onChange={(e) => set({ all_experts: e.target.checked })}
                    />
                    Tüm uzmanlar (yeni gelenler de)
                  </label>
                  {!s.all_experts &&
                    experts.map((e) => (
                      <label key={e.id} className="check">
                        <input
                          type="checkbox"
                          checked={s.expert_ids.includes(e.id)}
                          onChange={(x) =>
                            set({
                              expert_ids: x.target.checked
                                ? [...s.expert_ids, e.id]
                                : s.expert_ids.filter((i) => i !== e.id),
                            })
                          }
                        />
                        {e.name}
                      </label>
                    ))}
                </div>
                <div className="stack tight">
                  <b>Neler yapabilir?</b>
                  <label className="check">
                    <input type="checkbox" checked disabled />
                    Randevu ver, ertele, geldi/gelmedi işaretle (her zaman açık)
                  </label>
                  {SECRETARY_PERMS.map((k) => (
                    <label key={k} className="check">
                      <input
                        type="checkbox"
                        checked={can(s.perms, k)}
                        onChange={(e) => set({ perms: { ...s.perms, [k]: e.target.checked } })}
                      />
                      {PERM_LABEL[k].title}
                      {PERM_LABEL[k].hint && <span className="muted"> · {PERM_LABEL[k].hint}</span>}
                    </label>
                  ))}
                </div>
                <div className="row">
                  <button type="button" onClick={() => void save(s)}>
                    Kaydet
                  </button>
                  {msg && <span className={msg.ok ? 'ok' : 'error'}>{msg.text}</span>}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
