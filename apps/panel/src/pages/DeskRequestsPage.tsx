import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { BoardRequests } from '../components/BoardRequests';
import { IntakeDialog } from '../components/IntakeDialog';
import { PublicRequests } from '../components/PublicRequests';
import { SecretaryTerms } from '../components/SecretaryTerms';
import { fmtWhen } from '../lib/appointments';
import {
  type BoardHome,
  type BoardRequest,
  can,
  loadBoardHome,
  loadBoardRequests,
} from '../lib/secretary';

/** Sekreterin istekler sayfası: tüm bekleyen istekler tek listede. */
export function DeskRequestsPage() {
  const { current } = useAuth();
  const ws = current?.id ?? null;
  const navigate = useNavigate();
  const [home, setHome] = useState<BoardHome | null>(null);
  const [rows, setRows] = useState<BoardRequest[]>([]);
  const [intake, setIntake] = useState<{ id: string; name: string; when: string } | null>(null);

  const loadHome = useCallback(() => {
    if (ws) void loadBoardHome(ws).then(setHome);
  }, [ws]);
  useEffect(loadHome, [loadHome]);
  const load = useCallback(() => {
    if (ws && home?.accepted) void loadBoardRequests(ws).then(setRows);
  }, [ws, home]);
  useEffect(load, [load]);

  if (!ws) return null;
  if (!home) return <p className="muted">Yükleniyor…</p>;
  if (!home.accepted) return <SecretaryTerms workspaceId={ws} onAccepted={loadHome} />;
  const name = (id: string) => home.experts.find((e) => e.id === id)?.name ?? 'Uzman';
  return (
    <section className="stack">
      <h1>Randevu istekleri</h1>
      {home.role === 'secretary' && !can(home.perms, 'requests') ? (
        <p className="muted">İstekleri yanıtlama yetkiniz kapalı. Klinik yöneticisi açabilir.</p>
      ) : (
        <BoardRequests
          full
          requests={rows}
          home={home}
          expertName={name}
          onPropose={(r) => navigate(`/pano?istek=${r.id}`)}
          onChanged={load}
          onAccepted={(id, r) => {
            const limits = home.experts.find((e) => e.id === r.expert_id)?.limits ?? {};
            if (home.role === 'manager' || (can(home.perms, 'intake') && can(limits, 'intake')))
              setIntake({ id, name: r.client_name ?? 'Danışan', when: fmtWhen(r.starts_at) });
          }}
        />
      )}
      {(home.role === 'manager' || can(home.perms, 'requests')) && (
        <PublicRequests workspaceId={ws} expertName={name} />
      )}
      {intake && (
        <IntakeDialog
          appointmentId={intake.id}
          workspaceId={ws}
          clientName={intake.name}
          when={intake.when}
          forDesk
          onClose={() => setIntake(null)}
        />
      )}
    </section>
  );
}
