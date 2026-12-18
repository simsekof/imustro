import { CallApi, CallView, type JoinInfo } from '@imustro/call';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ActivityList } from '../components/ActivityList';
import { type ActivityItem, loadActivity } from '../lib/activity';
import { supabase } from '../lib/supabase';

const api = new CallApi(`${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/call`);

interface ApptRow {
  id: string;
  workspace_id: string;
  client_id: string;
  starts_at: string;
  client: { display_name: string } | null;
}

/**
 * Uzman: görüntülü görüşme ve yanında yalnız uzmanın gördüğü özet
 * (son görüşmeden beri gelenler). Sonraki randevu görüşmeden çıkmadan
 * yeni sekmede verilir.
 */
export function CallPage() {
  const { id } = useParams();
  const [appt, setAppt] = useState<ApptRow | null>(null);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [acts, setActs] = useState<ActivityItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [closed, setClosed] = useState(false);
  const [external, setExternal] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const { data } = await supabase
        .from('appointments')
        .select(
          'id, workspace_id, client_id, starts_at, client:profiles!appointments_client_id_fkey(display_name)',
        )
        .eq('id', id)
        .maybeSingle();
      const a = data as unknown as ApptRow | null;
      if (!a) return setError('Randevu bulunamadı.');
      setAppt(a);
      // Son yapılan görüşmeden beri (yoksa son 30 gün) paylaşılanlar.
      const { data: last } = await supabase
        .from('appointments')
        .select('starts_at')
        .eq('client_id', a.client_id)
        .eq('status', 'completed')
        .lt('starts_at', a.starts_at)
        .order('starts_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const since = last
        ? new Date((last as { starts_at: string }).starts_at)
        : new Date(Date.now() - 30 * 86_400_000);
      void loadActivity({ workspaceId: a.workspace_id, clientId: a.client_id, since, limit: 20 })
        .then(setActs)
        .catch(() => {});
      // Uzmanın kendi bağlantısı (Zoom/Meet/Teams) varsa onu aç.
      const st = await supabase.rpc('call_state', { p_appointment_id: a.id });
      const cs = (
        st.data as { provider: string; external_url: string | null; reason: string | null }[] | null
      )?.[0];
      if (cs?.provider === 'external') {
        if (cs.external_url) return setExternal(cs.external_url);
        return setError(cs.reason ?? 'Bağlantı henüz açılmadı.');
      }
      const code = await supabase.rpc('create_call_code', { p_appointment_id: a.id });
      if (code.error) return setError(code.error.message);
      try {
        setInfo(await api.join(code.data as string));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Görüşmeye bağlanılamadı.');
      }
    })();
  }, [id]);

  async function close() {
    if (!appt) return;
    const { error: e } = await supabase.rpc('close_appointment', {
      p_id: appt.id,
      p_status: 'completed',
    });
    if (e) return setError(e.message);
    setClosed(true);
  }

  const name = appt?.client?.display_name || 'Danışan';
  if (error)
    return (
      <section className="stack">
        <h1>Görüşme</h1>
        <p className="error">{error}</p>
        <Link to="/takvim">Takvime dön</Link>
      </section>
    );
  if (external)
    return (
      <section className="stack">
        <h1>Görüşme</h1>
        <p>
          Bu görüşme senin kendi bağlantınla yapılıyor. Danışan aynı bağlantıyı görüşme saatinde
          görür.
        </p>
        <div className="row">
          <a className="button" href={external} target="_blank" rel="noreferrer">
            Bağlantıyı aç
          </a>
          <button type="button" className="secondary" onClick={() => setDone(true)}>
            Görüşme bitti
          </button>
        </div>
      </section>
    );
  if (done)
    return (
      <section className="stack">
        <h1>Görüşme bitti</h1>
        {closed ? (
          <p>Randevu "yapıldı" olarak kapatıldı.</p>
        ) : (
          <div className="row">
            <button type="button" onClick={() => void close()}>
              Görüşme yapıldı olarak kapat
            </button>
          </div>
        )}
        <div className="row">
          <Link to={`/takvim?danisan=${appt?.client_id ?? ''}`}>Sonraki randevuyu ver</Link>
          <Link to={`/danisanlar/${appt?.client_id ?? ''}`}>Danışan sayfası</Link>
        </div>
      </section>
    );
  if (!info) return <p className="muted">Görüşme hazırlanıyor…</p>;
  return (
    <section className="call-page">
      <CallView
        api={api}
        info={info}
        onEnded={() => setDone(true)}
        onMessage={() => window.open(`/danisanlar/${appt?.client_id}#mesajlar`, '_blank')}
        sidebar={
          <>
            <div>
              <b style={{ fontSize: 19 }}>{name}</b>
              <span className="ic-mut">Bu bölümü yalnız sen görürsün</span>
            </div>
            <b>Son görüşmeden beri</b>
            <div className="card">
              <ActivityList items={acts} showClient={false} />
            </div>
            <a
              className="ic-bt"
              style={{ marginTop: 'auto', textAlign: 'center', textDecoration: 'none' }}
              href={`/takvim?danisan=${appt?.client_id ?? ''}`}
              target="_blank"
              rel="noreferrer"
            >
              Sonraki randevuyu ver
            </a>
          </>
        }
      />
    </section>
  );
}
