import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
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
      <h1>Danışanlar</h1>
      <p className="muted">
        Danışana ölçek atamak ve gelişimini görmek için adına tıklayın. Randevu ve program kaydı
        bilgileri sonraki aşamada bu ekrana eklenecek.
      </p>
      {error && <p className="error">{error}</p>}
      <input placeholder="Ada göre ara" value={q} onChange={(e) => setQ(e.target.value)} />
      <fieldset className="card stack">
        <legend>Danışanlar ({shown.length})</legend>
        {shown.length === 0 ? (
          <p className="muted">Görebileceğiniz danışan yok.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Danışan</th>
                <th>Katılım</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.user_id} className={r.status === 'active' ? '' : 'muted'}>
                  <td>
                    <Link to={`/danisanlar/${r.user_id}`}>
                      {r.profile?.display_name || '(adsız)'}
                    </Link>
                  </td>
                  <td>{fmtDate(r.joined_at)}</td>
                  <td>{r.status === 'active' ? 'Etkin' : 'Askıda'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </fieldset>
    </section>
  );
}
