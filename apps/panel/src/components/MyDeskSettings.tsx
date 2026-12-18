import { useCallback, useEffect, useState } from 'react';
import { can, EXPERT_LIMIT_PERMS, PERM_LABEL, type Perms, type Room } from '../lib/secretary';
import { supabase } from '../lib/supabase';

/**
 * Uzmanın "Ayarlarım"ı: bana bakan sekreterler + benim randevularımda neleri
 * yapamayacakları, ve oda alışkanlığım. Sekreter yoksa / oda yoksa bölüm çıkmaz.
 */
export function MyDeskSettings({ workspaceId, me }: { workspaceId: string; me: string }) {
  const [desk, setDesk] = useState<{
    secretaries: { id: string; name: string }[];
    limits: Perms;
  } | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [pref, setPref] = useState<{ room_id: string | null; online_onsite: boolean }>({
    room_id: null,
    online_onsite: true,
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    void supabase
      .rpc('my_secretaries', { p_workspace_id: workspaceId })
      .then(({ data }) => setDesk((data as typeof desk) ?? null));
    void supabase
      .from('rooms')
      .select('id, name, note, hours, active')
      .eq('workspace_id', workspaceId)
      .eq('active', true)
      .order('sort')
      .then(({ data }) => setRooms((data ?? []) as Room[]));
    void supabase
      .from('expert_room_prefs')
      .select('room_id, online_onsite')
      .eq('workspace_id', workspaceId)
      .eq('expert_id', me)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setPref(data as typeof pref);
      });
  }, [workspaceId, me]);
  useEffect(load, [load]);

  async function saveLimits(limits: Perms) {
    const { error } = await supabase.rpc('set_my_secretary_limits', {
      p_workspace_id: workspaceId,
      p_perms: limits,
    });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi.' });
    load();
  }
  async function savePref(next: typeof pref) {
    setPref(next);
    const { error } = await supabase.rpc('set_expert_room_prefs', {
      p_workspace_id: workspaceId,
      p_expert_id: me,
      p_room_id: next.room_id,
      p_online_onsite: next.online_onsite,
    });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi.' });
  }

  return (
    <>
      {desk && desk.secretaries.length > 0 && (
        <fieldset className="card stack">
          <legend>Sekreterim</legend>
          <p className="muted" style={{ margin: 0 }}>
            {desk.secretaries.map((s) => s.name).join(', ')} randevularını yönetebilir. Notlarını,
            form yanıtlarını ve mesajlarını göremez. Senin randevularında yapmasını istemediklerini
            kapat:
          </p>
          {EXPERT_LIMIT_PERMS.map((k) => (
            <label key={k} className="check">
              <input
                type="checkbox"
                checked={can(desk.limits, k)}
                onChange={(e) => void saveLimits({ ...desk.limits, [k]: e.target.checked })}
              />
              {PERM_LABEL[k].title}
              {PERM_LABEL[k].hint && <span className="muted"> · {PERM_LABEL[k].hint}</span>}
            </label>
          ))}
          <p className="muted" style={{ margin: 0 }}>
            Klinik bir yetkiyi kapattıysa burada açık görünse de kapalıdır.
          </p>
        </fieldset>
      )}
      {rooms.length > 0 && (
        <fieldset className="card stack">
          <legend>Oda tercihim</legend>
          <label>
            Odam
            <select
              value={pref.room_id ?? ''}
              onChange={(e) => void savePref({ ...pref, room_id: e.target.value || null })}
            >
              <option value="">Boş olan herhangi bir oda</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Hep {r.name} (boşsa)
                </option>
              ))}
            </select>
          </label>
          <label>
            Çevrim içi görüşmelerde
            <select
              value={pref.online_onsite ? 'in' : 'out'}
              onChange={(e) => void savePref({ ...pref, online_onsite: e.target.value === 'in' })}
            >
              <option value="in">Klinikten bağlanırım (oda ayrılır)</option>
              <option value="out">Dışarıdan bağlanırım (oda gerekmez)</option>
            </select>
          </label>
          <p className="muted" style={{ margin: 0 }}>
            Yalnız varsayılandır; her randevuda ayrıca değiştirebilirsin.
          </p>
        </fieldset>
      )}
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
    </>
  );
}
