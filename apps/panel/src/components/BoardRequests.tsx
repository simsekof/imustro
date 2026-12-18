import { useState } from 'react';
import { fmtWhen } from '../lib/appointments';
import { type BoardHome, type BoardRequest, can } from '../lib/secretary';
import { supabase } from '../lib/supabase';

/**
 * Panodaki bekleyen randevu istekleri. Sunucu yalnız istek yetkisi olan
 * uzmanların isteklerini döndürür; danışanın notu buraya hiç gelmez.
 */
export function BoardRequests({
  requests,
  home,
  expertName,
  onPropose,
  onChanged,
  onAccepted,
  full = false,
}: {
  requests: BoardRequest[];
  home: BoardHome;
  expertName: (id: string) => string;
  onPropose: (r: BoardRequest) => void;
  onChanged: () => void;
  onAccepted?: (appointmentId: string, r: BoardRequest) => void;
  full?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!full && home.role === 'secretary' && !can(home.perms, 'requests')) return null;
  if (!full && requests.length === 0) return null;

  async function act(r: BoardRequest, fn: string, args: Record<string, unknown>) {
    setBusy(r.id);
    const { data, error: e } = await supabase.rpc(fn, args);
    setBusy(null);
    if (e) return setError(e.message);
    setError(null);
    onChanged();
    if (fn === 'respond_appointment_request' && data) onAccepted?.(data as string, r);
  }

  const fresh = requests.filter((r) => r.requested_by === 'client').length;
  return (
    <div className="card stack" id="istekler">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Randevu istekleri</strong>
        {fresh > 0 && <span className="chip yellow">{fresh} yanıt bekliyor</span>}
      </div>
      {requests.length === 0 && <p className="muted">Bekleyen istek yok.</p>}
      {requests.map((r) => (
        <div key={r.id} className="request-row">
          <div className="grow">
            <strong>{r.client_name ?? 'Danışan'}</strong>
            <div className="muted">
              {expertName(r.expert_id)} · {fmtWhen(r.starts_at)} · {r.duration_min} dk
              {r.mode === 'in_person' ? ' · yüz yüze' : ''}
            </div>
            {r.requested_by === 'expert' && (
              <div className="muted">Başka saat önerildi; danışanın yanıtı bekleniyor.</div>
            )}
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
                onClick={() => onPropose(r)}
              >
                Başka saat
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
    </div>
  );
}
