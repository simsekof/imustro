import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { fmtWhen } from '../lib/appointments';
import { type ApptRequest, loadOpenRequests } from '../lib/intake';
import { supabase } from '../lib/supabase';
import { IntakeDialog } from './IntakeDialog';

/**
 * Bekleyen randevu istekleri (uzmanın kendi). Danışanın isteği: Onayla / Başka saat öner /
 * Reddet. Uzmanın önerisi: danışanın yanıtı beklenir, geri çekilebilir.
 * Sayfa açılınca tek sorgu; yoklama yok.
 */
export function RequestList({
  workspaceId,
  me,
  onChanged,
  title = 'Randevu istekleri',
}: {
  workspaceId: string;
  me: string;
  onChanged?: () => void;
  title?: string;
}) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<ApptRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [intake, setIntake] = useState<{ id: string; name: string; when: string } | null>(null);

  const load = useCallback(
    () => void loadOpenRequests(workspaceId, me).then(setRows),
    [workspaceId, me],
  );
  useEffect(load, [load]);

  async function act(r: ApptRequest, fn: string, args: Record<string, unknown>) {
    setBusy(r.id);
    const { data, error: e } = await supabase.rpc(fn, args);
    setBusy(null);
    if (e) return setError(e.message);
    setError(null);
    load();
    onChanged?.();
    if (fn === 'respond_appointment_request' && data)
      setIntake({
        id: data as string,
        name: r.client?.display_name ?? 'Danışan',
        when: fmtWhen(r.starts_at),
      });
  }

  if (!rows.length && !intake) return null;
  return (
    <div className="card stack">
      <strong>{title}</strong>
      {rows.map((r) => (
        <div key={r.id} className="request-row">
          <div className="grow">
            <strong>{r.client?.display_name ?? 'Danışan'}</strong>
            <div className="muted">
              {fmtWhen(r.starts_at)} · {r.duration_min} dk
              {r.requested_by === 'expert' ? ' · senin önerin, danışanın yanıtı bekleniyor' : ''}
            </div>
            {r.note && <div className="muted">“{r.note}”</div>}
          </div>
          {r.requested_by === 'client' ? (
            <div className="row">
              <button
                type="button"
                className="secondary"
                disabled={busy === r.id}
                onClick={() =>
                  void act(r, 'respond_appointment_request', { p_id: r.id, p_accept: false })
                }
              >
                Reddet
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy === r.id}
                onClick={() => navigate(`/takvim?istek=${r.id}`)}
              >
                Başka saat öner
              </button>
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() =>
                  void act(r, 'respond_appointment_request', { p_id: r.id, p_accept: true })
                }
              >
                Onayla
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="link"
              disabled={busy === r.id}
              onClick={() => void act(r, 'withdraw_appointment_request', { p_id: r.id })}
            >
              Geri çek
            </button>
          )}
        </div>
      ))}
      {error && <p className="error">{error}</p>}
      {intake && (
        <IntakeDialog
          appointmentId={intake.id}
          workspaceId={workspaceId}
          clientName={intake.name}
          when={intake.when}
          onClose={() => setIntake(null)}
        />
      )}
    </div>
  );
}
