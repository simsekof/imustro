import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface ExpertRow {
  title_code: string;
  bio: string;
  status: 'unverified' | 'verified' | 'suspended';
}

export const EXPERT_STATUS_LABEL: Record<ExpertRow['status'], string> = {
  unverified: 'Doğrulama bekliyor',
  verified: 'Doğrulandı',
  suspended: 'Askıda',
};

/** Giriş yapan kişinin uzman profili (yoksa null). */
export function useMyExpert(userId: string | null) {
  const [row, setRow] = useState<ExpertRow | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!userId) return setLoading(false);
    const { data } = await supabase
      .from('experts')
      .select('title_code, bio, status')
      .eq('user_id', userId)
      .maybeSingle();
    setRow((data as ExpertRow | null) ?? null);
    setLoading(false);
  }, [userId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { row, loading, reload };
}

/** Unvan + kısa tanıtım. Unvan listesi platformun yönettiği expert_titles tablosundan gelir. */
export function ExpertFields({
  row,
  onSaved,
  intro,
}: {
  row: ExpertRow | null;
  onSaved: () => void;
  intro?: string;
}) {
  const [titles, setTitles] = useState<{ code: string; name: string }[]>([]);
  const [title, setTitle] = useState(row?.title_code ?? '');
  const [bio, setBio] = useState(row?.bio ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void supabase
      .from('expert_titles')
      .select('code, name')
      .eq('active', true)
      .order('name')
      .then(({ data }) => setTitles(data ?? []));
  }, []);

  async function save() {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user || !title) return setMsg({ ok: false, text: 'Unvan seçin.' });
    const q = row
      ? supabase.from('experts').update({ title_code: title, bio }).eq('user_id', u.user.id)
      : supabase.from('experts').insert({ user_id: u.user.id, title_code: title, bio });
    const { error } = await q;
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi.' });
    if (!error) onSaved();
  }

  return (
    <fieldset className="card stack">
      <legend>Uzman profili</legend>
      {intro && <p className="muted">{intro}</p>}
      <label>
        Unvan
        <select value={title} onChange={(e) => setTitle(e.target.value)}>
          <option value="">Seçin…</option>
          {titles.map((t) => (
            <option key={t.code} value={t.code}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Kısa tanıtım
        <textarea rows={4} maxLength={4000} value={bio} onChange={(e) => setBio(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" onClick={() => void save()}>
          Kaydet
        </button>
        {msg && <span className={msg.ok ? 'ok' : 'error'}>{msg.text}</span>}
      </div>
    </fieldset>
  );
}
