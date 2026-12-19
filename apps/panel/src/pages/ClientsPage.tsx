import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { loadPlaceholders, QuickAddClient } from '../components/QuickAddClient';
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
  const { current, roles } = useAuth();
  const wsId = current?.id ?? null;
  const manager = roles.includes('owner') || roles.includes('admin');
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [experts, setExperts] = useState<{ id: string; name: string }[] | undefined>(undefined);
  const [rows, setRows] = useState<ClientRow[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const onlyUnassigned = params.get('uzmansiz') === '1';
  const [unassigned, setUnassigned] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!wsId) return;
    void reload;
    void loadPlaceholders(wsId).then(setPending);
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
  }, [wsId, reload]);

  // Yönetici kaydederken uzmanı seçer (liste yalnız form açılınca).
  useEffect(() => {
    if (!adding || !manager || !wsId || experts) return;
    void supabase.rpc('team_overview', { p_workspace_id: wsId }).then(({ data }) => {
      const list = (
        (data ?? []) as { user_id: string; display_name: string; role: string; status: string }[]
      )
        .filter((m) => ['owner', 'admin', 'expert'].includes(m.role) && m.status === 'active')
        .map((m) => ({ id: m.user_id, name: m.display_name }));
      setExperts(list);
    });
  }, [adding, manager, wsId, experts]);

  // Genel bakıştaki "uzmanı yok" bağlantısı: yalnız yönetici (sunucu denetler).
  useEffect(() => {
    if (!wsId || !onlyUnassigned) return;
    void supabase
      .rpc('unassigned_clients', { p_workspace_id: wsId })
      .then(({ data }) => setUnassigned(new Set((data ?? []) as string[])));
  }, [wsId, onlyUnassigned]);

  const shown = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('tr');
    const base =
      onlyUnassigned && unassigned ? rows.filter((r) => unassigned.has(r.user_id)) : rows;
    return s
      ? base.filter((r) => (r.profile?.display_name ?? '').toLocaleLowerCase('tr').includes(s))
      : base;
  }, [rows, q, onlyUnassigned, unassigned]);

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
        {!adding && (
          <button type="button" onClick={() => setAdding(true)}>
            + Yeni danışan
          </button>
        )}
      </PageHead>
      {adding && wsId && (
        <QuickAddClient
          workspaceId={wsId}
          experts={manager ? experts : undefined}
          bookHref={(id) => `/takvim?danisan=${id}`}
          onAdded={() => setReload((n) => n + 1)}
          onClose={() => setAdding(false)}
        />
      )}
      <p className="muted" style={{ margin: 0 }}>
        Programını, randevularını, mesajlarını, ölçek ve egzersiz yanıtlarını görmek için adına
        tıklayın.
      </p>
      {error && <p className="error">{error}</p>}
      {onlyUnassigned && (
        <div className="row warn-box">
          <span>
            Yalnız <b>hiçbir uzmana bağlı olmayan</b> danışanlar gösteriliyor. Bir uzmana atamak
            için danışanın sayfasından programa kaydedebilir ya da randevu verebilirsin.
          </span>
          <button type="button" className="link" onClick={() => setParams({})}>
            Tümünü göster
          </button>
        </div>
      )}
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
                {pending.has(r.user_id) ? (
                  <span className="chip yellow">Uygulamaya katılmadı</span>
                ) : (
                  <span className={`chip${r.status === 'active' ? '' : ' grey'}`}>
                    {r.status === 'active' ? 'Etkin' : 'Askıda'}
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
      </fieldset>
    </section>
  );
}
