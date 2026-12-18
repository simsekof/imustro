import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const FEED_BASE = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/calendar`;

/**
 * Google / Outlook / Apple Takvim'e tek yönlü abonelik. Bağlantı yalnız
 * oluşturulduğu an gösterilir (sunucu yalnız özetini saklar); kaybolursa yenisi alınır.
 * Takvimde danışan adı görünmez, yalnız "Görüşme" ve saat.
 */
export function CalendarFeedCard({ workspaceId }: { workspaceId: string }) {
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('my_calendar_feed', { p_workspace_id: workspaceId });
    setSince((data as string | null) ?? null);
  }, [workspaceId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('create_calendar_feed', {
      p_workspace_id: workspaceId,
    });
    setBusy(false);
    if (e) return setError(e.message);
    setUrl(`${FEED_BASE}?t=${data as string}`);
    setCopied(false);
    void load();
  }

  async function revoke() {
    setBusy(true);
    await supabase.rpc('revoke_calendar_feed', { p_workspace_id: workspaceId });
    setBusy(false);
    setUrl(null);
    void load();
  }

  return (
    <fieldset className="card stack">
      <legend>Takvim bağlantısı (Google, Outlook, Apple)</legend>
      <p className="muted" style={{ margin: 0 }}>
        Randevularınız kendi takviminizde de görünür (tek yönlü; takvimde danışan adı yazmaz, yalnız
        "Görüşme" ve saat). Takvim uygulamaları birkaç saatte bir günceller.
      </p>
      {url ? (
        <div className="stack tight">
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <div className="row">
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
            >
              {copied ? 'Kopyalandı' : 'Bağlantıyı kopyala'}
            </button>
            <small className="muted">
              Bu bağlantı yalnız şimdi gösterilir. Google Takvim: Diğer takvimler › + › URL ile.
              Outlook: Takvim ekle › Web'den abone ol.
            </small>
          </div>
        </div>
      ) : (
        since && (
          <p className="muted" style={{ margin: 0 }}>
            Etkin bir bağlantınız var ({new Date(since).toLocaleDateString('tr-TR')} tarihinde
            oluşturuldu). Kaybettiyseniz yenisini oluşturun; eskisi çalışmaz olur.
          </p>
        )
      )}
      <div className="row">
        <button
          type="button"
          className={since ? 'secondary' : ''}
          disabled={busy}
          onClick={() => void create()}
        >
          {since ? 'Yeni bağlantı oluştur' : 'Bağlantı oluştur'}
        </button>
        {since && (
          <button type="button" className="secondary" disabled={busy} onClick={() => void revoke()}>
            Bağlantıyı kapat
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}

interface TransferRow {
  id: string;
  created_at: string;
  share_notes: boolean;
  client: { display_name: string } | null;
  to: { display_name: string } | null;
}

/** Devrettiğim danışanlar: notlarımı yeni uzmanla paylaşmayı açıp kapatırım. */
export function MyTransfers({ me }: { me: string }) {
  const [rows, setRows] = useState<TransferRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase
      .from('client_transfers')
      .select(
        'id, created_at, share_notes, client:profiles!client_transfers_client_id_fkey(display_name), to:profiles!client_transfers_to_expert_fkey(display_name)',
      )
      .eq('from_expert', me)
      .order('created_at', { ascending: false })
      .limit(50);
    setRows((data ?? []) as unknown as TransferRow[]);
  }, [me]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!rows?.length) return null;
  return (
    <fieldset className="card stack">
      <legend>Devrettiğim danışanlar</legend>
      <p className="muted" style={{ margin: 0 }}>
        Görüşme notlarınız (yazılı ve sesli) yalnız siz izin verirseniz yeni uzmana görünür.
        İstediğiniz zaman kapatabilirsiniz.
      </p>
      {rows.map((r) => (
        <label key={r.id} className="row">
          <input
            type="checkbox"
            checked={r.share_notes}
            onChange={async (e) => {
              setError(null);
              const { error: err } = await supabase.rpc('set_transfer_note_sharing', {
                p_transfer_id: r.id,
                p_share: e.target.checked,
              });
              if (err) setError(err.message);
              void load();
            }}
          />
          <span className="grow">
            {r.client?.display_name || 'Danışan'} → {r.to?.display_name || 'Uzman'} ·{' '}
            {new Date(r.created_at).toLocaleDateString('tr-TR')} · notlarımı paylaş
          </span>
        </label>
      ))}
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}

interface Person {
  id: string;
  name: string;
}

/**
 * Danışanı başka uzmana devret. Program ve açık atamalar yeni uzmana geçer;
 * gelecek randevular taşınır (dolu olanlar iptal) ya da iptal edilir.
 * Notları paylaşma kararı yalnız devreden uzmanındır.
 */
export function TransferCard({
  workspaceId,
  clientId,
  me,
  onDone,
}: {
  workspaceId: string;
  clientId: string;
  me: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<{ from: Person[]; to: Person[] } | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [future, setFuture] = useState<'move' | 'cancel'>('move');
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open || opts) return;
    void supabase
      .rpc('transfer_options', { p_workspace_id: workspaceId, p_client_id: clientId })
      .then(({ data, error }) => {
        if (error) return setMsg({ ok: false, text: error.message });
        const o = data as { from: Person[]; to: Person[] };
        setOpts(o);
        setFrom(o.from.find((p) => p.id === me)?.id ?? o.from[0]?.id ?? '');
      });
  }, [open, opts, workspaceId, clientId, me]);

  async function run() {
    if (!from || !to) return;
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.rpc('transfer_client', {
      p_workspace_id: workspaceId,
      p_client_id: clientId,
      p_from: from,
      p_to: to,
      p_future: future,
      p_share_notes: from === me && share,
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    const r = data as { moved: number; cancelled: number };
    setMsg({
      ok: true,
      text: `Devredildi. ${r.moved} randevu taşındı, ${r.cancelled} randevu iptal edildi.`,
    });
    onDone();
  }

  if (!open) {
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        Danışanı başka uzmana devret
      </button>
    );
  }
  const toList = (opts?.to ?? []).filter((p) => p.id !== from);
  return (
    <fieldset className="card stack">
      <legend>Danışanı devret</legend>
      {!opts && !msg && <p className="muted">Yükleniyor…</p>}
      {opts && (
        <>
          {opts.from.length > 1 && (
            <label>
              Devreden uzman
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                {opts.from.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Yeni uzman
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Seçin…</option>
              {toList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="seg" aria-label="Gelecek randevular">
            <button
              type="button"
              aria-pressed={future === 'move'}
              onClick={() => setFuture('move')}
            >
              Gelecek randevular yeni uzmana geçsin
            </button>
            <button
              type="button"
              aria-pressed={future === 'cancel'}
              onClick={() => setFuture('cancel')}
            >
              İptal edilsin
            </button>
          </fieldset>
          {from === me ? (
            <label className="row tight">
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
              Görüşme notlarımı (yazılı ve sesli) yeni uzmanla paylaş (sonra Profilim'den
              değiştirebilirim)
            </label>
          ) : (
            <small className="muted">
              Notlar paylaşılmaz; paylaşmayı yalnız devreden uzman kendi Profilim sayfasından
              açabilir.
            </small>
          )}
          <small className="muted">
            Program ve açık ödevler yeni uzmana geçer. Mesajlar eski uzmanda kalır; devreden uzman
            danışanı artık listesinde görmez.
          </small>
          <div className="row">
            <button type="button" disabled={busy || !to || !from} onClick={() => void run()}>
              Devret
            </button>
            <button type="button" className="secondary" onClick={() => setOpen(false)}>
              Vazgeç
            </button>
          </div>
        </>
      )}
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
    </fieldset>
  );
}
