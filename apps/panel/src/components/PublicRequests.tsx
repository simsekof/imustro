import { useCallback, useEffect, useState } from 'react';
import { fmtWhen, waLink } from '../lib/appointments';
import { supabase } from '../lib/supabase';
import { ConfirmButton } from './ConfirmButton';

interface PublicRequest {
  id: string;
  expert_id: string;
  starts_at: string;
  duration_min: number;
  mode: 'online' | 'in_person';
  name: string;
  phone: string;
  note: string;
  expires_at: string;
}

interface Accepted {
  id: string;
  name: string;
  existing: boolean;
  url: string | null;
  code: string | null;
}

/**
 * Web sitesinden (herkese açık randevu sayfası) gelen bekleyen istekler. Görünürlük
 * sunucuda: isteğin uzmanı, yönetici ya da istek yetkili sekreter. Onaylayınca kişi
 * danışan olarak kaydedilir ve randevu verilir; davet WhatsApp ile gönderilir.
 */
export function PublicRequests({
  workspaceId,
  expertId,
  expertName,
  onChanged,
}: {
  workspaceId: string;
  /** Verilirse yalnız bu uzmanın istekleri. */
  expertId?: string;
  expertName?: (id: string) => string;
  onChanged?: () => void;
}) {
  const [rows, setRows] = useState<PublicRequest[]>([]);
  const [done, setDone] = useState<Accepted | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    let q = supabase
      .from('public_requests')
      .select('id, expert_id, starts_at, duration_min, mode, name, phone, note, expires_at')
      .eq('workspace_id', workspaceId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('starts_at')
      .limit(50);
    if (expertId) q = q.eq('expert_id', expertId);
    void q.then(({ data }) => setRows((data ?? []) as PublicRequest[]));
  }, [workspaceId, expertId]);
  useEffect(load, [load]);

  if (!rows.length && !done) return null;

  async function accept(r: PublicRequest) {
    setMsg(null);
    const { data, error } = await supabase.rpc('accept_public_request', { p_id: r.id });
    if (error) return setMsg(error.message);
    const d = data as { existing: boolean; code?: string; text?: string; phone?: string };
    setDone({
      id: r.id,
      name: r.name,
      existing: d.existing,
      url: d.text && d.phone ? waLink(d.phone, d.text) : null,
      code: d.code ?? null,
    });
    load();
    onChanged?.();
  }

  async function decline(r: PublicRequest) {
    setMsg(null);
    const { error } = await supabase.rpc('decline_public_request', { p_id: r.id });
    if (error) return setMsg(error.message);
    load();
    onChanged?.();
  }

  return (
    <div className="card stack">
      <strong>Web sitesinden gelen randevu istekleri</strong>
      {done && (
        <div className="row warn-box">
          <span className="grow">
            {done.name} için randevu verildi.{' '}
            {done.existing
              ? 'Bu numara kayıtlı bir danışana ait; randevu onun kaydına eklendi.'
              : 'Kişi "uygulamaya katılmadı" danışanı olarak kaydedildi.'}
          </span>
          {done.url && (
            <a className="button" href={done.url} target="_blank" rel="noreferrer">
              Daveti WhatsApp ile gönder
            </a>
          )}
          {done.code && !done.url && <small className="muted">Davet kodu: {done.code}</small>}
          <button type="button" className="link" onClick={() => setDone(null)}>
            Kapat
          </button>
        </div>
      )}
      {msg && <p className="error">{msg}</p>}
      {rows.map((r) => (
        <div key={r.id} className="row list-row">
          <div className="grow stack tight">
            <b>
              {r.name} · {fmtWhen(r.starts_at)} · {r.duration_min} dk ·{' '}
              {r.mode === 'in_person' ? 'Yüz yüze' : 'Çevrim içi'}
            </b>
            <span className="muted">
              {r.phone}
              {expertName ? ` · ${expertName(r.expert_id)}` : ''}
              {r.note ? ` · “${r.note}”` : ''}
            </span>
          </div>
          <button type="button" onClick={() => void accept(r)}>
            Onayla
          </button>
          <ConfirmButton label="Reddet" onConfirm={() => decline(r)} />
        </div>
      ))}
    </div>
  );
}
