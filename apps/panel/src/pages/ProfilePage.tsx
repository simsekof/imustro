import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { EXPERT_STATUS_LABEL, ExpertFields, useMyExpert } from '../components/ExpertFields';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

/** Kişinin kendi profili: ad ve (uzmansa) unvan + tanıtım. */
export function ProfilePage() {
  const { session, roles, current } = useAuth();
  const uid = session?.user.id ?? null;
  const expert = useMyExpert(uid);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    void supabase
      .from('profiles')
      .select('display_name')
      .eq('id', uid)
      .single()
      .then(({ data }) => setName(data?.display_name ?? ''));
  }, [uid]);

  async function saveName() {
    const { error } = await supabase.from('profiles').update({ display_name: name }).eq('id', uid);
    setMsg(error ? error.message : 'Kaydedildi.');
  }

  return (
    <section className="stack">
      <h1>Profilim</h1>
      <fieldset className="card stack">
        <legend>Kişisel</legend>
        <label>
          Ad soyad
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="muted">{session?.user.email}</p>
        <div className="row">
          <button type="button" onClick={() => void saveName()}>
            Kaydet
          </button>
          {msg && <span className="ok">{msg}</span>}
        </div>
      </fieldset>
      {current && roles.some((r) => r === 'expert' || r === 'owner' || r === 'admin') && uid && (
        <MessagingToggle workspaceId={current.id} me={uid} />
      )}
      {!expert.loading && (expert.row || roles.includes('expert')) && (
        <>
          {expert.row && (
            <p>
              Doğrulama durumu: <strong>{EXPERT_STATUS_LABEL[expert.row.status]}</strong>
            </p>
          )}
          <ExpertFields
            key={expert.row?.title_code ?? 'yeni'}
            row={expert.row}
            onSaved={expert.reload}
          />
        </>
      )}
    </section>
  );
}

/** Uzman kendi mesaj ayarını açar/kapatır (kurum kapattıysa açılamaz). */
function MessagingToggle({ workspaceId, me }: { workspaceId: string; me: string }) {
  const clinic = useSetting('messages.enabled', { workspaceId });
  const mine = useSetting('messages.expert_open', { workspaceId, expertId: me });
  const [on, setOn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const value = on ?? !!mine;
  async function toggle(v: boolean) {
    const { error } = await supabase.rpc('set_my_messaging', {
      p_workspace_id: workspaceId,
      p_open: v,
    });
    if (error) return setMsg(error.message);
    setOn(v);
    setMsg('Kaydedildi.');
  }
  return (
    <fieldset className="card stack">
      <legend>Mesajlaşma</legend>
      <label className="row">
        <input
          type="checkbox"
          checked={!!clinic && value}
          disabled={!clinic}
          onChange={(e) => void toggle(e.target.checked)}
        />
        Danışanlarım bana mesaj yazabilsin
      </label>
      <p className="muted" style={{ margin: 0 }}>
        {!clinic
          ? 'Kurumunuz mesajlaşmayı kapattı.'
          : value
            ? 'Açık: danışanlarınızla yazışabilirsiniz.'
            : 'Kapalı: iletişim yalnız randevu erteleme ve iptal notuyla olur. Eski mesajlar silinmez.'}
      </p>
      {msg && <span className="ok">{msg}</span>}
    </fieldset>
  );
}
