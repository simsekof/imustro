import { CallApi, CallView, type JoinInfo } from '@imustro/call';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ActivityList } from '../components/ActivityList';
import { IntakeList } from '../components/AppointmentCard';
import { NoteBox, PrevNote, VoiceNote } from '../components/SessionNote';
import { Icon } from '../components/ui';
import { type ActivityItem, loadActivity } from '../lib/activity';
import { fmtWhen } from '../lib/appointments';
import { INTAKE_EMBED, type IntakeStatus } from '../lib/intake';
import { type NoteDraft, newDraft, useSessionNote } from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';

const api = new CallApi(`${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/call`);

interface ApptRow {
  id: string;
  workspace_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  status: string;
  client: { display_name: string } | null;
  intake?: IntakeStatus[];
}

/** Sağdaki, yalnız uzmanın gördüğü bölüm: son görüşmeden beri gelenler + görüşme notu. */
function CallSide({
  name,
  acts,
  draft,
  clientId,
  intake,
  startsAt,
}: {
  name: string;
  acts: ActivityItem[];
  draft: NoteDraft;
  clientId: string;
  intake: IntakeStatus[];
  startsAt: string;
}) {
  const note = useSessionNote(draft);
  return (
    <>
      <div>
        <b style={{ fontSize: 19 }}>{name}</b>
        <span className="ic-mut">Bu bölümü yalnız sen görürsün</span>
      </div>
      <div className="card">
        <b>Son görüşmeden beri</b>
        <ActivityList items={acts} showClient={false} newTab />
      </div>
      {intake.length > 0 && (
        <div className="card">
          <IntakeList intake={intake} clientId={clientId} />
        </div>
      )}
      <PrevNote clientId={clientId} before={startsAt} inCall />
      <NoteBox note={note} grow />
      <a
        className="ic-bt"
        style={{ textAlign: 'center', textDecoration: 'none' }}
        href={`/takvim?danisan=${clientId}`}
        target="_blank"
        rel="noreferrer"
      >
        Sonraki randevuyu ver
      </a>
    </>
  );
}

/** Görüşme bitti: aynı yazılı not sürer, sesli not, tamamla. */
function AfterCall({ appt, draft, me }: { appt: ApptRow; draft: NoteDraft; me: string }) {
  const note = useSessionNote(draft);
  const [status, setStatus] = useState(appt.status);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = appt.client?.display_name || 'Danışan';

  async function complete() {
    setBusy(true);
    setError(null);
    await note.flush();
    const { error: e } = await supabase.rpc('close_appointment', {
      p_id: appt.id,
      p_status: 'completed',
    });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus('completed');
  }

  return (
    <section className="stack after-call">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ margin: 0 }}>Görüşme bitti</h1>
          <span className="muted">
            {name} · {fmtWhen(appt.starts_at)} · {appt.duration_min} dakika
          </span>
        </div>
        <span className="lock-chip">
          <Icon name="lock" /> Yalnız sen görürsün
        </span>
      </div>
      <NoteBox note={note} title="Yazılı not" />
      <VoiceNote workspaceId={appt.workspace_id} me={me} draft={draft} ensureId={note.ensureId} />
      {error && <p className="error">{error}</p>}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <Link className="button secondary" to={`/takvim?danisan=${appt.client_id}`}>
          Sonraki randevuyu ver
        </Link>
        {status === 'scheduled' ? (
          <button type="button" disabled={busy} onClick={() => void complete()}>
            ✓ Görüşmeyi tamamla
          </button>
        ) : (
          <span className="muted">
            {status === 'completed'
              ? 'Görüşme tamamlandı olarak kapatıldı.'
              : 'Bu randevu zaten kapatılmış.'}{' '}
            <Link to={`/danisanlar/${appt.client_id}#randevular`}>Danışan sayfası</Link>
          </span>
        )}
      </div>
    </section>
  );
}

/**
 * Uzman: görüntülü görüşme ve yanında yalnız uzmanın gördüğü özet
 * (son görüşmeden beri gelenler) ile görüşme notu. Sonraki randevu
 * görüşmeden çıkmadan yeni sekmede verilir.
 */
export function CallPage() {
  const { id } = useParams();
  const [appt, setAppt] = useState<ApptRow | null>(null);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [acts, setActs] = useState<ActivityItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [external, setExternal] = useState<string | null>(null);
  const me = useAuth().session?.user.id ?? '';
  const draft = useMemo(() => (id ? newDraft(id) : null), [id]);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const { data } = await supabase
        .from('appointments')
        .select(
          `id, workspace_id, client_id, starts_at, duration_min, status, client:profiles!appointments_client_id_fkey(display_name), ${INTAKE_EMBED}`,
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

  const name = appt?.client?.display_name || 'Danışan';
  if (error)
    return (
      <section className="stack">
        <h1>Görüşme</h1>
        <p className="error">{error}</p>
        <Link to="/takvim">Takvime dön</Link>
      </section>
    );
  const side =
    appt && draft ? (
      <CallSide
        name={name}
        acts={acts}
        draft={draft}
        clientId={appt.client_id}
        intake={appt.intake ?? []}
        startsAt={appt.starts_at}
      />
    ) : null;
  if (done && appt && draft) return <AfterCall appt={appt} draft={draft} me={me} />;
  if (external)
    return (
      <section className="call-page">
        <div className="ic-win">
          <div className="ext-call stack">
            <h1>Görüşme · {name}</h1>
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
          </div>
          <aside className="ic-side">{side}</aside>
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
        sidebar={side}
      />
    </section>
  );
}
