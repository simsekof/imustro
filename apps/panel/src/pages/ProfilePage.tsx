import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { EXPERT_STATUS_LABEL, ExpertFields, useMyExpert } from '../components/ExpertFields';
import { supabase } from '../lib/supabase';

/** Kişinin kendi profili: ad ve (uzmansa) unvan + tanıtım. */
export function ProfilePage() {
  const { session, roles } = useAuth();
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
