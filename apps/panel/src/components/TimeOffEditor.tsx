import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

interface Off {
  id: string;
  expert_id: string | null;
  starts_at: string;
  ends_at: string;
  note: string;
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * İzin günleri: tam günler (başlangıç gününün 00:00'ından bitiş gününün sonuna).
 * expertId null ise kliniğin kapalı günleri (yalnız yönetici). Bu günlerde boş saat
 * görünmez ve randevu verilemez; var olan randevular kendiliğinden iptal edilmez.
 */
export function TimeOffEditor({
  workspaceId,
  expertId,
  onSaved,
}: {
  workspaceId: string;
  expertId: string | null;
  onSaved?: () => void;
}) {
  const [rows, setRows] = useState<Off[] | null>(null);
  const [from, setFrom] = useState(ymd(new Date()));
  const [to, setTo] = useState(ymd(new Date()));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    let q = supabase
      .from('time_off')
      .select('id, expert_id, starts_at, ends_at, note')
      .eq('workspace_id', workspaceId)
      .gt('ends_at', new Date().toISOString())
      .order('starts_at')
      .limit(50);
    q = expertId ? q.or(`expert_id.eq.${expertId},expert_id.is.null`) : q.is('expert_id', null);
    const { data } = await q;
    setRows((data ?? []) as Off[]);
  }, [workspaceId, expertId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add() {
    const [y1, m1, d1] = from.split('-').map(Number);
    const [y2, m2, d2] = to.split('-').map(Number);
    if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return;
    const start = new Date(y1, m1 - 1, d1);
    const end = new Date(y2, m2 - 1, d2 + 1);
    if (end <= start) return setMsg({ ok: false, text: 'Bitiş günü başlangıçtan önce olamaz.' });
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.rpc('save_time_off', {
      p_workspace_id: workspaceId,
      p_expert_id: expertId,
      p_starts_at: start.toISOString(),
      p_ends_at: end.toISOString(),
      p_note: note.trim(),
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    const n = (data as { appointments: number }).appointments;
    setMsg({
      ok: n === 0,
      text:
        n === 0
          ? 'Kaydedildi.'
          : `Kaydedildi. Bu günlerde ${n} planlı randevu var: ajandadan erteleyin ya da iptal edin.`,
    });
    setNote('');
    void load();
    onSaved?.();
  }

  async function remove(id: string) {
    const { error } = await supabase.rpc('delete_time_off', { p_id: id });
    if (error) return setMsg({ ok: false, text: error.message });
    void load();
    onSaved?.();
  }

  return (
    <div className="stack">
      {rows?.length === 0 && <p className="muted">Yaklaşan izin yok.</p>}
      {rows?.map((r) => {
        const last = new Date(new Date(r.ends_at).getTime() - 1).toISOString();
        const mine = expertId ? r.expert_id === expertId : r.expert_id === null;
        return (
          <div key={r.id} className="row">
            <span className="grow">
              {day(r.starts_at)}
              {day(last) !== day(r.starts_at) ? ` – ${day(last)}` : ''}
              {r.expert_id === null && expertId ? ' · Klinik kapalı' : ''}
              {r.note ? ` · ${r.note}` : ''}
            </span>
            {mine && (
              <button type="button" className="link" onClick={() => void remove(r.id)}>
                Kaldır
              </button>
            )}
          </div>
        );
      })}
      <div className="row">
        <label>
          İlk gün
          <input
            type="date"
            value={from}
            min={ymd(new Date())}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Son gün
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="grow">
          Not (isteğe bağlı, danışan görmez)
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void add()}>
          {expertId ? 'İzin ekle' : 'Kapalı gün ekle'}
        </button>
        {msg && <small className={msg.ok ? 'muted' : 'error'}>{msg.text}</small>}
      </div>
    </div>
  );
}
