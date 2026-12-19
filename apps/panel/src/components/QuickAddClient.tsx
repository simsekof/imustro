import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { waLink } from '../lib/appointments';
import { supabase } from '../lib/supabase';
import { ConfirmButton } from './ConfirmButton';

interface Invite {
  code: string;
  text: string;
  phone: string | null;
}

/** Davet metnini WhatsApp'ta açar (kişi kendi WhatsApp'ından gönderir; ücretsiz). */
function openWhatsApp(inv: Invite): string | null {
  const url = inv.phone ? waLink(inv.phone, inv.text) : null;
  if (!url) return 'Telefon numarası geçersiz ya da görme yetkiniz yok; kodu elle iletin.';
  window.open(url, '_blank', 'noopener');
  return null;
}

/**
 * Danışanı ad ve telefonla kaydet. Hesabı olmadan randevu verilebilir; kişiye özel
 * kodu girince kayıt ve randevular kendi hesabına geçer.
 * experts verilmezse kaydeden uzmanın kendisine bağlanır.
 */
export function QuickAddClient({
  workspaceId,
  experts,
  bookHref,
  onAdded,
  onClose,
}: {
  workspaceId: string;
  experts?: { id: string; name: string }[] | undefined;
  /** Kayıttan sonra "Randevu ver" bağlantısı (verilmezse gösterilmez). */
  bookHref?: ((clientId: string) => string) | undefined;
  onAdded: (clientId: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [expert, setExpert] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<(Invite & { client_id: string }) | null>(null);

  useEffect(() => {
    if (experts?.length === 1) setExpert(experts[0]?.id ?? '');
  }, [experts]);

  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('quick_add_client', {
      p_workspace_id: workspaceId,
      p_name: name.trim(),
      p_phone: phone.trim(),
      ...(expert ? { p_expert_id: expert } : {}),
    });
    setBusy(false);
    if (e) return setError(e.message);
    const r = data as Invite & { client_id: string };
    setDone(r);
    onAdded(r.client_id);
  }

  if (done) {
    return (
      <fieldset className="card stack">
        <legend>{name} kaydedildi</legend>
        <p style={{ margin: 0 }}>
          Kişiye özel davet kodu: <strong>{done.code}</strong>
        </p>
        <small className="muted">
          Danışan uygulamada "Davet kodum var" adımında bu kodu girince randevuları ve kaydı kendi
          hesabına geçer. Uygulamayı kullanmasa da randevu verebilirsiniz.
        </small>
        <div className="row">
          <button type="button" onClick={() => setError(openWhatsApp(done))}>
            WhatsApp ile davet gönder
          </button>
          {bookHref && (
            <Link className="button secondary" to={bookHref(done.client_id)}>
              Randevu ver
            </Link>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setDone(null);
              setName('');
              setPhone('');
            }}
          >
            Bir danışan daha
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Kapat
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </fieldset>
    );
  }
  return (
    <fieldset className="card stack">
      <legend>Yeni danışan (ad ve telefonla)</legend>
      <div className="row">
        <label className="grow">
          Ad soyad
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grow">
          Telefon
          <input
            value={phone}
            inputMode="tel"
            maxLength={24}
            placeholder="0555 123 45 67"
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        {experts && experts.length > 1 && (
          <label className="grow">
            Uzmanı
            <select value={expert} onChange={(e) => setExpert(e.target.value)}>
              <option value="">Sonra seçilecek</option>
              {experts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <button
          type="button"
          disabled={busy || name.trim().length < 2 || phone.trim().length < 7}
          onClick={() => void save()}
        >
          Kaydet
        </button>
        <button type="button" className="secondary" onClick={onClose}>
          Vazgeç
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}

/** Henüz uygulamaya katılmamış danışana daveti (yeniden) gönder. */
export function InviteAgainButton({
  workspaceId,
  clientId,
  label = 'Daveti WhatsApp ile gönder',
}: {
  workspaceId: string;
  clientId: string;
  label?: string;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  return (
    <span className="row tight">
      <button
        type="button"
        className="link"
        onClick={async () => {
          // Pencere tıklamayla hemen açılır (açılır pencere engelleyicisi için).
          const win = window.open('about:blank', '_blank');
          const { data, error } = await supabase.rpc('client_invite_message', {
            p_workspace_id: workspaceId,
            p_client_id: clientId,
          });
          const inv = data as Invite | null;
          const url = inv?.phone ? waLink(inv.phone, inv.text) : null;
          if (inv) setCode(inv.code);
          if (error || !url) {
            win?.close();
            return setMsg(
              error?.message ?? 'Telefon yok ya da görme yetkiniz yok; kodu elle iletin.',
            );
          }
          if (win) win.location.href = url;
        }}
      >
        {label}
      </button>
      {code && <small className="muted">Kod: {code}</small>}
      {msg && <small className="error">{msg}</small>}
    </span>
  );
}

/** Danışanın kaydı hesapsız mı (uygulamaya katılmadı)? Kliniğin bu listesi tek sorguda. */
export async function loadPlaceholders(workspaceId: string): Promise<Set<string>> {
  const { data } = await supabase
    .from('placeholder_clients')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .limit(1000);
  return new Set(((data ?? []) as { user_id: string }[]).map((r) => r.user_id));
}

/**
 * Uygulamaya katılmamış danışan kaydı: adı düzelt ya da yanlış kaydı sil.
 * Görüşmesi yapılmış kayıt silinmez (sunucu reddeder).
 */
export function PlaceholderEdit({
  workspaceId,
  clientId,
  name,
  onRenamed,
  onDeleted,
}: {
  workspaceId: string;
  clientId: string;
  name: string;
  onRenamed: (name: string) => void;
  onDeleted: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function rename() {
    if (draft === null) return;
    const { error } = await supabase.rpc('rename_placeholder_client', {
      p_workspace_id: workspaceId,
      p_client_id: clientId,
      p_name: draft,
    });
    if (error) return setMsg({ ok: false, text: error.message });
    setDraft(null);
    setMsg({ ok: true, text: 'Ad düzeltildi.' });
    onRenamed(draft.trim());
  }

  async function remove() {
    const { data, error } = await supabase.rpc('delete_placeholder_client', {
      p_workspace_id: workspaceId,
      p_client_id: clientId,
    });
    if (error) return setMsg({ ok: false, text: error.message });
    const n = (data as number | null) ?? 0;
    setMsg({ ok: true, text: n ? `Kayıt ve ${n} randevusu silindi.` : 'Kayıt silindi.' });
    onDeleted();
  }

  return (
    <span className="row tight">
      {draft === null ? (
        <button type="button" className="link" onClick={() => setDraft(name)}>
          Adı düzelt
        </button>
      ) : (
        <>
          <input
            value={draft}
            maxLength={120}
            aria-label="Ad soyad"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="button" disabled={draft.trim().length < 2} onClick={() => void rename()}>
            Kaydet
          </button>
          <button type="button" className="secondary" onClick={() => setDraft(null)}>
            Vazgeç
          </button>
        </>
      )}
      <ConfirmButton label="Kaydı sil" onConfirm={remove} />
      {msg && <small className={msg.ok ? 'ok' : 'error'}>{msg.text}</small>}
    </span>
  );
}
