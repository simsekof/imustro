import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Avatar, Icon, PageHead } from '../components/ui';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface ClientRow {
  user_id: string;
  status: 'active' | 'suspended';
  joined_at: string;
  profile: { display_name: string } | null;
}

/**
 * Danışanlar. Yönetici kliniğin tüm danışanlarını, uzman yalnız kendi
 * danışanlarını görür (süzme veritabanındaki RLS kuralında).
 */
export function ClientsPage() {
  const { current } = useAuth();
  const wsId = current?.id ?? null;
  const [rows, setRows] = useState<ClientRow[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wsId) return;
    void supabase
      .from('workspace_members')
      .select('user_id, status, joined_at, profile:profiles(display_name)')
      .eq('workspace_id', wsId)
      .eq('role', 'client')
      .order('joined_at', { ascending: false })
      .limit(500)
      .then(({ data, error: e }) => {
        setError(e?.message ?? null);
        setRows((data ?? []) as unknown as ClientRow[]);
      });
  }, [wsId]);

  const shown = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('tr');
    return s
      ? rows.filter((r) => (r.profile?.display_name ?? '').toLocaleLowerCase('tr').includes(s))
      : rows;
  }, [rows, q]);

  return (
    <section className="stack">
      <PageHead title="Danışanlar" eyebrow={`${rows.length} danışan`}>
        <label className="search-box">
          <Icon name="search" />
          <input
            aria-label="Ada göre ara"
            placeholder="Ada göre ara"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
      </PageHead>
      <p className="muted" style={{ margin: 0 }}>
        Programını, randevularını, mesajlarını, ölçek ve egzersiz yanıtlarını görmek için adına
        tıklayın.
      </p>
      {error && <p className="error">{error}</p>}
      <fieldset className="card stack">
        <legend>Danışanlar ({shown.length})</legend>
        {shown.length === 0 ? (
          <p className="muted">Görebileceğiniz danışan yok.</p>
        ) : (
          <div>
            {shown.map((r) => (
              <Link className="prow" key={r.user_id} to={`/danisanlar/${r.user_id}`}>
                <Avatar name={r.profile?.display_name || '?'} id={r.user_id} />
                <div>
                  <b>{r.profile?.display_name || '(adsız)'}</b>
                  <span className="muted">Katılım: {fmtDate(r.joined_at)}</span>
                </div>
                <span className={`chip${r.status === 'active' ? '' : ' grey'}`}>
                  {r.status === 'active' ? 'Etkin' : 'Askıda'}
                </span>
              </Link>
            ))}
          </div>
        )}
      </fieldset>
    </section>
  );
}
