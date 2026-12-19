import { useEffect, useState } from 'react';
import {
  type Appt,
  fmtKurus,
  PAY_METHOD_LABEL,
  type PayMethod,
  type Payment,
  waLink,
} from '../lib/appointments';
import type { NoteRow } from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { AudioPlayer } from './SessionNote';

/**
 * WhatsApp ile hatırlat: sunucu telefonu ve ayardaki hazır metni verir, kartı
 * "hatırlatıldı" diye işaretler. Mesajı kişi kendi WhatsApp'ından gönderir (ücretsiz).
 */
export function ReminderButton({
  a,
  onDone,
}: {
  a: { id: string; reminded_at?: string | null | undefined };
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function open() {
    // Pencere tıklamayla hemen açılır (açılır pencere engelleyicisi için), adres sonra yazılır.
    const win = window.open('about:blank', '_blank');
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('appointment_reminder', { p_id: a.id });
    setBusy(false);
    const r = data as { phone: string; text: string } | null;
    const url = r ? waLink(r.phone, r.text) : null;
    if (e || !url) {
      win?.close();
      return setError(e?.message ?? 'Telefon numarası geçersiz.');
    }
    if (win) win.location.href = url;
    else window.location.href = url;
    onDone?.();
  }
  return (
    <>
      <button type="button" className="secondary" disabled={busy} onClick={() => void open()}>
        WhatsApp ile hatırlat{a.reminded_at ? ' (gönderildi)' : ''}
      </button>
      {error && <small className="error">{error}</small>}
    </>
  );
}

// Ödeme takibi açık mı: klinik başına bir kez sorulur (her kart ayrı sorgu atmaz).
const trackingCache = new Map<string, Promise<boolean>>();
function trackingEnabled(ws: string): Promise<boolean> {
  let p = trackingCache.get(ws);
  if (!p) {
    p = Promise.resolve(
      supabase
        .from('settings')
        .select('scope, value, valid_from, valid_to')
        .eq('key', 'payments.tracking_enabled')
        .or(`workspace_id.is.null,workspace_id.eq.${ws}`)
        .lte('valid_from', new Date().toISOString())
        .order('valid_from', { ascending: false }),
    ).then(({ data }) => {
      const now = Date.now();
      const rows = ((data ?? []) as { scope: string; value: unknown; valid_to: string | null }[])
        .filter((r) => !r.valid_to || Date.parse(r.valid_to) > now)
        .sort((x, y) => (x.scope === 'workspace' ? 0 : 1) - (y.scope === 'workspace' ? 0 : 1));
      return rows[0]?.value === true;
    });
    trackingCache.set(ws, p);
  }
  return p;
}

/** Ücret ve ödendi/bekliyor işareti. Entegrasyon yok: kişi elle işaretler. */
export function PaymentRow({ a, onChanged }: { a: Appt; onChanged: () => void }) {
  const [on, setOn] = useState(false);
  const [edit, setEdit] = useState(false);
  const [price, setPrice] = useState('');
  const [method, setMethod] = useState<PayMethod>('transfer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p: Payment | null = a.payment ?? null;

  useEffect(() => {
    let alive = true;
    void trackingEnabled(a.workspace_id).then((v) => {
      if (alive) setOn(v);
    });
    return () => {
      alive = false;
    };
  }, [a.workspace_id]);

  async function startEdit() {
    setEdit(true);
    if (p) {
      setPrice(String(p.price_kurus / 100));
      setMethod(p.method ?? 'transfer');
      return;
    }
    // Yeni ücret: uzmanın son girdiği tutar önerilir (tek küçük sorgu, yalnız açılınca).
    const { data } = await supabase
      .from('appointment_payments')
      .select('price_kurus, method')
      .eq('expert_id', a.expert_id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const last = data as { price_kurus: number; method: PayMethod | null } | null;
    if (last) {
      setPrice(String(last.price_kurus / 100));
      if (last.method) setMethod(last.method);
    }
  }

  async function save(status: 'pending' | 'paid' | 'none') {
    const tl = Number(price.replace(',', '.'));
    if (status !== 'none' && !(tl >= 0 && tl <= 1_000_000))
      return setError('Geçerli bir tutar yazın.');
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc('set_appointment_payment', {
      p_id: a.id,
      p_status: status,
      p_price_kurus: status === 'none' ? null : Math.round(tl * 100),
      p_method: status === 'none' ? null : method,
    });
    setBusy(false);
    if (e) return setError(e.message);
    setEdit(false);
    onChanged();
  }

  if (!on) return null;
  if (!edit) {
    return (
      <div className="row tight">
        {p ? (
          <>
            <span className={p.status === 'paid' ? 'chip' : 'chip yellow'}>
              {fmtKurus(p.price_kurus)} · {p.status === 'paid' ? 'Ödendi' : 'Ödeme bekleniyor'}
              {p.method ? ` · ${PAY_METHOD_LABEL[p.method]}` : ''}
            </span>
            {p.status === 'pending' && (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => {
                  setPrice(String(p.price_kurus / 100));
                  setMethod(p.method ?? 'transfer');
                  void (async () => {
                    setBusy(true);
                    const { error: e } = await supabase.rpc('set_appointment_payment', {
                      p_id: a.id,
                      p_status: 'paid',
                      p_price_kurus: p.price_kurus,
                      p_method: p.method ?? 'transfer',
                    });
                    setBusy(false);
                    if (e) setError(e.message);
                    else onChanged();
                  })();
                }}
              >
                Ödendi işaretle
              </button>
            )}
            <button type="button" className="link" onClick={() => void startEdit()}>
              Düzenle
            </button>
          </>
        ) : (
          <button type="button" className="link" onClick={() => void startEdit()}>
            + Ücret ekle
          </button>
        )}
        {error && <small className="error">{error}</small>}
      </div>
    );
  }
  return (
    <div className="stack tight">
      <div className="row">
        <label>
          Tutar (₺)
          <input
            inputMode="decimal"
            value={price}
            style={{ width: '8rem' }}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
        <label>
          Yöntem
          <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
            {(Object.keys(PAY_METHOD_LABEL) as PayMethod[]).map((m) => (
              <option key={m} value={m}>
                {PAY_METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void save('paid')}>
          Ödendi
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void save('pending')}
        >
          Ödeme bekleniyor
        </button>
        {p && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void save('none')}
          >
            Ücreti kaldır
          </button>
        )}
        <button type="button" className="secondary" onClick={() => setEdit(false)}>
          Vazgeç
        </button>
      </div>
      {error && <small className="error">{error}</small>}
    </div>
  );
}

/** Devreden uzmanın paylaştığı not: yalnız okunur. */
export function SharedNote({
  note,
  expertName,
}: {
  note: NoteRow;
  expertName?: string | undefined;
}) {
  const body = note.body.trim();
  const audios = [...note.audios].sort((x, y) => x.created_at.localeCompare(y.created_at));
  if (!body && !audios.length) return null;
  return (
    <div className="prev-note">
      <div className="prev-note-head">
        Önceki uzmanın notu{expertName ? ` · ${expertName}` : ''} (yalnız okunur)
      </div>
      <div className="prev-note-body">
        {body && <p className="note-text">{body}</p>}
        {audios.map((x) => (
          <AudioPlayer key={x.id} path={x.path} seconds={x.seconds} />
        ))}
      </div>
    </div>
  );
}

export interface Repeat {
  /** 0 = tek randevu, 1 = her hafta, 2 = iki haftada bir. */
  every: 0 | 1 | 2;
  count: number;
}

/** Yeni randevuda tekrar seçimi (sınırı sunucu, calendar.series_max ayarıyla denetler). */
export function SeriesFields({
  value,
  onChange,
}: {
  value: Repeat;
  onChange: (r: Repeat) => void;
}) {
  return (
    <div className="row">
      <label>
        Tekrar
        <select
          value={value.every}
          onChange={(e) => onChange({ ...value, every: Number(e.target.value) as Repeat['every'] })}
        >
          <option value={0}>Tek randevu</option>
          <option value={1}>Her hafta aynı saatte</option>
          <option value={2}>İki haftada bir</option>
        </select>
      </label>
      {value.every > 0 && (
        <label>
          Kaç görüşme
          <input
            type="number"
            min={2}
            max={52}
            value={value.count}
            style={{ width: '5rem' }}
            onChange={(e) => onChange({ ...value, count: Number(e.target.value) || 2 })}
          />
        </label>
      )}
    </div>
  );
}

export interface SeriesItem {
  n: number;
  starts_at: string;
  ok: boolean;
  id?: string;
  reason?: string;
}

/** Seriyi verir; dolu haftalar atlanır. Döner: ilk randevu ve kullanıcıya özet. */
export async function bookSeries(args: {
  ws: string;
  clientId: string;
  first: string;
  duration: number;
  repeat: Repeat;
  expertId?: string;
  mode: string;
  onsite: boolean | null;
  roomId: string | null;
  note: string;
  /** true: hiçbir şey yazılmaz, yalnız hangi tarihlerin olacağı döner. */
  dryRun?: boolean;
}): Promise<{
  firstId: string | null;
  summary: string;
  items: SeriesItem[];
  error: string | null;
}> {
  const { data, error } = await supabase.rpc('book_series', {
    p_workspace_id: args.ws,
    p_client_id: args.clientId,
    p_first: args.first,
    p_duration: args.duration,
    p_every_weeks: args.repeat.every,
    p_count: args.repeat.count,
    p_mode: args.mode,
    p_onsite: args.onsite,
    p_room_id: args.roomId,
    p_note: args.note,
    p_dry_run: !!args.dryRun,
    ...(args.expertId ? { p_expert_id: args.expertId } : {}),
  });
  if (error) return { firstId: null, summary: '', items: [], error: error.message };
  const r = data as { booked: number; items: SeriesItem[] };
  const skipped = r.items.filter((i) => !i.ok);
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
  const summary =
    `${r.items.length} görüşmeden ${r.booked} tanesi verildi.` +
    (skipped.length
      ? ` Dolu olduğu için atlananlar: ${skipped.map((i) => `${day(i.starts_at)} (${i.reason ?? 'dolu'})`).join(', ')}.`
      : '');
  return { firstId: r.items.find((i) => i.ok)?.id ?? null, summary, items: r.items, error: null };
}

/** Kaydetmeden önce: serinin tarihleri, dolu olanlar işaretli (atlanacak). */
export function SeriesPreview({ items }: { items: SeriesItem[] }) {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString('tr-TR', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
  const skipped = items.filter((i) => !i.ok).length;
  return (
    <div className="stack tight">
      <small className="muted">
        {items.length - skipped} randevu verilecek
        {skipped ? `, ${skipped} tarih dolu olduğu için atlanacak` : ''}:
      </small>
      {items.map((i) => (
        <small key={i.n} className={i.ok ? '' : 'error'}>
          {i.n}. {fmt(i.starts_at)}
          {i.ok ? '' : ` · atlanacak (${i.reason ?? 'dolu'})`}
        </small>
      ))}
    </div>
  );
}
