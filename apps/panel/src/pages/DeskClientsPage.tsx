import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import {
  InviteAgainButton,
  loadPlaceholders,
  PlaceholderEdit,
  QuickAddClient,
} from '../components/QuickAddClient';
import { SecretaryTerms } from '../components/SecretaryTerms';
import { Avatar, Icon } from '../components/ui';
import { fmtWhen } from '../lib/appointments';
import {
  type BoardHome,
  can,
  type DeskClient,
  INTAKE_LABEL,
  loadBoardHome,
  loadDeskClients,
} from '../lib/secretary';
import { supabase } from '../lib/supabase';

/**
 * Sekreterin danışan listesi: ad, uzman, sıradaki randevu, form durumu ve
 * (yetkiyle) telefon. Terapi bilgisi sunucudan hiç gelmez.
 */
export function DeskClientsPage() {
  const { current } = useAuth();
  const ws = current?.id ?? null;
  const [home, setHome] = useState<BoardHome | null>(null);
  const [rows, setRows] = useState<DeskClient[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState<Set<string>>(new Set());

  const loadHome = useCallback(() => {
    if (ws) void loadBoardHome(ws).then(setHome);
  }, [ws]);
  useEffect(loadHome, [loadHome]);

  // Arama yazıldıkça değil, kısa bir aradan sonra tek istek.
  useEffect(() => {
    if (!ws || !home?.accepted) return;
    void reload;
    const t = setTimeout(() => {
      void loadPlaceholders(ws).then(setPending);
      void loadDeskClients(ws, q)
        .then(setRows)
        .catch((e: Error) => setError(e.message));
    }, 300);
    return () => clearTimeout(t);
  }, [ws, home, q, reload]);

  if (!ws) return null;
  if (!home) return <p className="muted">Yükleniyor…</p>;
  if (!home.accepted) return <SecretaryTerms workspaceId={ws} onAccepted={loadHome} />;
  const canAdd = home.role === 'manager' || can(home.perms, 'clients');

  async function invite() {
    const { data, error: e } = await supabase.rpc('create_client_invite', { p_workspace_id: ws });
    if (e) return setError(e.message);
    setCode(data as string);
  }
  async function savePhone(id: string) {
    const { error: e } = await supabase.rpc('set_client_phone', {
      p_workspace_id: ws,
      p_client_id: id,
      p_phone: phone,
    });
    if (e) return setError(e.message);
    setEditing(null);
    setRows((r) =>
      (r ?? []).map((c) => (c.client_id === id ? { ...c, phone: phone.trim() || null } : c)),
    );
  }

  return (
    <section className="stack wide">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Danışanlar</h1>
        <div className="row">
          <input
            type="search"
            placeholder="Ad ya da telefon"
            aria-label="Danışan ara"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {canAdd && !adding && (
            <button type="button" onClick={() => setAdding(true)}>
              + Yeni danışan
            </button>
          )}
          {canAdd && (
            <button type="button" className="secondary" onClick={() => void invite()}>
              Genel davet kodu
            </button>
          )}
        </div>
      </div>
      {adding && (
        <QuickAddClient
          workspaceId={ws}
          experts={home.experts.map((e) => ({ id: e.id, name: e.name }))}
          bookHref={() => '/pano'}
          onAdded={() => setReload((n) => n + 1)}
          onClose={() => setAdding(false)}
        />
      )}
      {code && (
        <div className="card stack">
          <strong>Davet kodu: {code}</strong>
          <span className="muted">
            Danışan uygulamayı indirip bu kodu girer (14 gün geçerli, tek kullanımlık). Katılınca
            listede görünür; ardından randevu verebilirsiniz.
          </span>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="card">
        <div className="desk-row desk-head">
          <span />
          <span>Ad</span>
          <span>Uzmanı</span>
          <span>Sıradaki randevu</span>
          <span>Görüşme öncesi form</span>
          <span>Telefon</span>
        </div>
        {rows === null && <p className="muted">Yükleniyor…</p>}
        {rows?.length === 0 && <p className="muted">Kayıt yok.</p>}
        {rows?.map((c) => {
          const it = INTAKE_LABEL[c.intake];
          return (
            <div key={c.client_id} className="desk-row">
              <Avatar name={c.name ?? 'Danışan'} id={c.client_id} size="sm" />
              <span className="stack tight">
                <b>{c.name ?? 'Danışan'}</b>
                {pending.has(c.client_id) && (
                  <small>
                    <span className="chip yellow">Uygulamaya katılmadı</span>{' '}
                    {canAdd && (
                      <InviteAgainButton
                        workspaceId={ws}
                        clientId={c.client_id}
                        label="Davet gönder"
                      />
                    )}
                    {canAdd && (
                      <PlaceholderEdit
                        workspaceId={ws}
                        clientId={c.client_id}
                        name={c.name ?? ''}
                        onRenamed={(n) =>
                          setRows(
                            (r) =>
                              r?.map((x) =>
                                x.client_id === c.client_id ? { ...x, name: n } : x,
                              ) ?? r,
                          )
                        }
                        onDeleted={() => setReload((x) => x + 1)}
                      />
                    )}
                  </small>
                )}
              </span>
              <span>{c.experts.map((e) => e.name).join(', ') || '—'}</span>
              <span>{c.next_at ? fmtWhen(c.next_at) : 'Randevusu yok'}</span>
              <span>
                <span className={`chip ${it.tone}`}>{it.text}</span>
              </span>
              <span>
                {editing === c.client_id ? (
                  <span className="row">
                    <input
                      value={phone}
                      inputMode="tel"
                      maxLength={24}
                      aria-label="Telefon"
                      onChange={(e) => setPhone(e.target.value)}
                    />
                    <button type="button" onClick={() => void savePhone(c.client_id)}>
                      Kaydet
                    </button>
                  </span>
                ) : (
                  <>
                    {c.phone ?? <span className="muted">—</span>}{' '}
                    {canAdd && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          setEditing(c.client_id);
                          setPhone(c.phone ?? '');
                        }}
                      >
                        {c.phone ? 'Düzelt' : 'Ekle'}
                      </button>
                    )}
                  </>
                )}
              </span>
            </div>
          );
        })}
      </div>
      <div className="card row lock-note">
        <Icon name="lock" />
        <div>
          <b>Terapi bilgileri burada görünmez</b>
          <div className="muted">
            Notlar, form yanıtları, ölçekler, Duygu Kartları ve mesajlar yalnız uzmanda.
          </div>
        </div>
      </div>
    </section>
  );
}
