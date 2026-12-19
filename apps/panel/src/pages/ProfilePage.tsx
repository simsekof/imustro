import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { EXPERT_STATUS_LABEL, ExpertFields, useMyExpert } from '../components/ExpertFields';
import { MfaSettings } from '../components/Mfa';
import { MyPublicLinkCard } from '../components/PublicLinkCodes';
import { CalendarFeedCard, MyTransfers } from '../components/StaffExtras';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

/** Kişinin kendi profili: ad ve (uzmansa) unvan + tanıtım. */
export function ProfilePage() {
  const { session, roles, current } = useAuth();
  const uid = session?.user.id ?? null;
  const expert = useMyExpert(uid);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const mfaRequired = useSetting('security.staff_mfa_required', {
    workspaceId: current?.id ?? null,
  });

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
      <MfaSettings required={mfaRequired === true} />
      {current && roles.some((r) => r === 'expert' || r === 'owner' || r === 'admin') && uid && (
        <>
          <MessagingToggle workspaceId={current.id} me={uid} />
          <CallLinkSetting workspaceId={current.id} />
          <CalendarFeedCard workspaceId={current.id} />
          {roles.includes('expert') && <MyPublicLinkCard slug={current.slug} me={uid} />}
          <MyTransfers me={uid} />
        </>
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

/**
 * Görüşme yöntemi: Imustro görüşmesi (varsayılan) ya da uzmanın kendi Zoom/Meet/Teams
 * bağlantısı. Bağlantı danışana yalnız randevu saatinde gösterilir.
 */
function CallLinkSetting({ workspaceId }: { workspaceId: string }) {
  const [provider, setProvider] = useState<'imustro' | 'external'>('imustro');
  const [url, setUrl] = useState('');
  const [allowed, setAllowed] = useState(true);
  const [domains, setDomains] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void supabase.rpc('my_call_link', { p_workspace_id: workspaceId }).then(({ data }) => {
      const r = (
        data as
          | {
              provider: 'imustro' | 'external';
              url: string | null;
              allowed: boolean;
              domains: string;
            }[]
          | null
      )?.[0];
      if (!r) return;
      setProvider(r.provider);
      setUrl(r.url ?? '');
      setAllowed(r.allowed);
      setDomains(r.domains);
    });
  }, [workspaceId]);

  async function save(p: 'imustro' | 'external') {
    setMsg(null);
    setErr(null);
    const { error } = await supabase.rpc('set_my_call_link', {
      p_workspace_id: workspaceId,
      p_provider: p,
      p_url: url.trim() || null,
    });
    if (error) return setErr(error.message);
    setProvider(p);
    setMsg('Kaydedildi.');
  }

  return (
    <fieldset className="card stack">
      <legend>Görüntülü görüşme</legend>
      <label className="row">
        <input
          type="radio"
          name="call-provider"
          checked={provider === 'imustro'}
          onChange={() => void save('imustro')}
        />
        Imustro görüşmesi (önerilen: kayıt yok, bekleme ve kabul, yanda danışan özeti)
      </label>
      <label className="row">
        <input
          type="radio"
          name="call-provider"
          checked={provider === 'external'}
          disabled={!allowed}
          onChange={() => setProvider('external')}
        />
        Kendi bağlantım (Zoom, Meet, Teams)
      </label>
      {!allowed && <p className="muted">Kurumunuz kendi bağlantı kullanımını kapattı.</p>}
      {provider === 'external' && allowed && (
        <div className="stack">
          <label>
            Görüşme bağlantın
            <input
              value={url}
              maxLength={500}
              placeholder="https://zoom.us/j/…"
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            İzin verilen adresler: {domains}. Bağlantı danışana yalnız randevu saatinde gösterilir.
            Tek bir randevu için farklı bağlantıyı takvimden verebilirsin.
          </p>
          <p className="warn-box">
            Her görüşmede aynı bağlantıyı kullanıyorsan Zoom/Meet/Teams'te <b>bekleme odasını</b>{' '}
            açık tut; yoksa bir danışan önceki görüşmeye girebilir. Bu görüşmelerde veri ilgili
            şirketin sunucularından geçer; bekletip kabul etme, yan özet ve süre kaydı olmaz.
          </p>
          <div className="row">
            <button type="button" onClick={() => void save('external')}>
              Kaydet
            </button>
          </div>
        </div>
      )}
      {msg && <span className="ok">{msg}</span>}
      {err && <span className="error">{err}</span>}
    </fieldset>
  );
}
