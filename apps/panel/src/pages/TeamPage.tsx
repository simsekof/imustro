import type { Role } from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmButton } from '../components/ConfirmButton';
import { SecretaryScopes } from '../components/SecretaryScopes';
import { Avatar, IconBadge, PageHead } from '../components/ui';
import { type ClinicWeek, loadClinicWeek } from '../lib/clinicStats';
import { fmtDate, ROLE_LABEL } from '../lib/labels';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

interface MemberRow {
  user_id: string;
  display_name: string;
  email: string;
  role: Role;
  status: 'active' | 'suspended';
  joined_at: string;
}

interface Invite {
  id: string;
  code: string;
  role: Role;
  uses: number;
  max_uses: number | null;
  expires_at: string | null;
  created_at: string;
}

const INVITABLE: readonly Role[] = ['client', 'expert', 'secretary', 'admin'];

const inviteState = (i: Invite): { label: string; usable: boolean } => {
  if (i.expires_at && new Date(i.expires_at) <= new Date())
    return { label: 'Süresi doldu / iptal', usable: false };
  if (i.max_uses !== null && i.uses >= i.max_uses)
    return { label: 'Kullanım doldu', usable: false };
  return { label: 'Geçerli', usable: true };
};

/** Ekip ve davetler: yalnız sahip ve yönetici (menü + veritabanı kuralı). */
export function TeamPage() {
  const { current } = useAuth();
  const wsId = current?.id ?? null;
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'uzmanlar' | 'danisanlar' | 'davetler'>('uzmanlar');
  const [week, setWeek] = useState<ClinicWeek | null>(null);

  const load = useCallback(async () => {
    if (!wsId) return;
    loadClinicWeek(wsId).then(setWeek, () => setWeek(null));
    const [m, i] = await Promise.all([
      supabase.rpc('team_overview', { p_workspace_id: wsId }),
      supabase
        .from('workspace_invites')
        .select('id, code, role, uses, max_uses, expires_at, created_at')
        .eq('workspace_id', wsId)
        .order('created_at', { ascending: false })
        .limit(100),
    ]);
    setError(m.error?.message ?? i.error?.message ?? null);
    setMembers((m.data ?? []) as MemberRow[]);
    setInvites((i.data ?? []) as Invite[]);
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  const people = useMemo(() => {
    const byUser = new Map<string, { info: MemberRow; rows: MemberRow[] }>();
    for (const r of members) {
      const e = byUser.get(r.user_id) ?? { info: r, rows: [] };
      e.rows.push(r);
      byUser.set(r.user_id, e);
    }
    const rank = (rows: MemberRow[]) => Math.min(...rows.map((r) => ROLE_ORDER.indexOf(r.role)));
    return [...byUser.values()].sort(
      (a, b) =>
        rank(a.rows) - rank(b.rows) || a.info.display_name.localeCompare(b.info.display_name, 'tr'),
    );
  }, [members]);

  const staff = people.filter((p) => p.rows.some((r) => r.role !== 'client'));
  const clients = people.filter((p) => p.rows.every((r) => r.role === 'client'));

  const validInvites = invites.filter((i) => inviteState(i).usable).length;

  return (
    <section className="stack wide" style={{ gap: 20 }}>
      <PageHead title="Ekip" eyebrow={`${staff.length} kişilik ekip, ${clients.length} danışan`}>
        <button type="button" onClick={() => setTab('davetler')}>
          + Kişi davet et
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      <div className="page-tabs" role="tablist" aria-label="Ekip bölümleri">
        {(
          [
            ['uzmanlar', 'Uzmanlar'],
            ['danisanlar', `Danışanlar (${clients.length})`],
            ['davetler', `Davetler${validInvites ? ` (${validInvites})` : ''}`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'uzmanlar' && (
        <>
          <div className="grid-3">
            {week?.experts.map((e) => (
              <div className="card stack" key={e.id} style={{ gap: 12 }}>
                <div className="card-head" style={{ alignItems: 'center', margin: 0 }}>
                  <Avatar name={e.name} id={e.id} size="md" />
                  <span className={`chip${e.suspended ? ' grey' : ''}`}>
                    {e.suspended ? 'Askıda' : 'Etkin'}
                  </span>
                </div>
                <div>
                  <b style={{ fontSize: '1.1rem', display: 'block' }}>{e.name}</b>
                  <span className="muted">Uzman</span>
                </div>
                <div className="row" style={{ gap: 26 }}>
                  <div className="stat">
                    <div>
                      <strong>{e.clients}</strong>
                      <span className="muted">danışan</span>
                    </div>
                  </div>
                  <div className="stat">
                    <div>
                      <strong>{e.sessions}</strong>
                      <span className="muted">görüşme, bu hafta</span>
                    </div>
                  </div>
                </div>
                <span className="bar">
                  <i style={{ width: `${e.occupancy ?? 0}%` }} />
                </span>
                <span className="muted">
                  {e.occupancy === null ? 'Uygun saat girilmemiş' : `Ajandası %${e.occupancy} dolu`}
                </span>
              </div>
            ))}
            <button
              type="button"
              className="card add-card"
              style={{ color: 'var(--text)', font: 'inherit' }}
              onClick={() => setTab('davetler')}
            >
              <IconBadge name="plus" />
              <b>Yeni uzman davet et</b>
              <span className="muted">Kodu ya da linki gönder, gerisini kendisi tamamlar.</span>
            </button>
          </div>
          <MemberList
            title={`Ekip üyeleri ve roller (${staff.length})`}
            people={staff}
            onChanged={load}
          />
          {wsId && (
            <SecretaryScopes
              workspaceId={wsId}
              secretaries={members
                .filter((m) => m.role === 'secretary' && m.status === 'active')
                .map((m) => ({ id: m.user_id, name: m.display_name }))}
              experts={members
                .filter((m) => m.role === 'expert' && m.status === 'active')
                .map((m) => ({ id: m.user_id, name: m.display_name }))}
            />
          )}
        </>
      )}

      {tab === 'danisanlar' && (
        <MemberList title={`Danışanlar (${clients.length})`} people={clients} onChanged={load} />
      )}

      {tab === 'davetler' && (
        <>
          <p className="muted" style={{ margin: 0 }}>
            Yeni kişiler davet koduyla katılır: kodu kişiye iletin, kişi uygulamada ya da panelde
            kodu girer. Kodun hangi rolü vereceğini siz seçersiniz.
          </p>
          {current?.kind === 'platform' && <OrgInvites />}
          {wsId && (
            <InviteForm
              workspaceId={wsId}
              onCreated={load}
              title={current?.kind === 'platform' ? 'Imustro ekibine kişi ekle' : 'Yeni davet kodu'}
            />
          )}
          <InviteList invites={invites} onChanged={load} />
        </>
      )}
    </section>
  );
}

const joinLink = (code: string) => `${window.location.origin}/katil?kod=${code}`;

interface OrgInvite {
  id: string;
  code: string;
  kind: 'clinic' | 'solo';
  name: string;
  expires_at: string;
  used_at: string | null;
}

/** Platform: yeni kurum (çok uzmanlı) ya da bağımsız uzman davet eder. Kod tek kullanımlık. */
function OrgInvites() {
  const days = useSetting('team.invite_valid_days', { workspaceId: null });
  const [rows, setRows] = useState<OrgInvite[]>([]);
  const [kind, setKind] = useState<OrgInvite['kind']>('clinic');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('org_invites')
      .select('id, code, kind, name, expires_at, used_at')
      .order('created_at', { ascending: false })
      .limit(50);
    setError(e?.message ?? null);
    setRows((data ?? []) as OrgInvite[]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    const d = Number(days ?? 14);
    const { error: e } = await supabase.from('org_invites').insert({
      kind,
      name: name.trim(),
      expires_at: new Date(Date.now() + d * 86_400_000).toISOString(),
    });
    setError(e?.message ?? null);
    setName('');
    void load();
  }

  return (
    <fieldset className="card stack">
      <legend>Kurum ya da bağımsız uzman davet et</legend>
      <p className="muted">
        Kurum davetinde kişi kurumu açar ve yöneticisi olur; kendi uzmanlarını sonra kendisi davet
        eder. Kod tek kullanımlıktır.
      </p>
      <div className="row">
        <label>
          Tür
          <select value={kind} onChange={(e) => setKind(e.target.value as OrgInvite['kind'])}>
            <option value="clinic">Kurum / klinik</option>
            <option value="solo">Bağımsız uzman</option>
          </select>
        </label>
        <label>
          Önerilen ad (isteğe bağlı)
          <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="button" onClick={() => void create()}>
          Kod oluştur
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {rows.length > 0 && (
        <table className="table">
          <tbody>
            {rows.map((r) => {
              const usable = !r.used_at && new Date(r.expires_at) > new Date();
              return (
                <tr key={r.id} className={usable ? '' : 'muted'}>
                  <td>
                    <code>{r.code}</code>
                  </td>
                  <td>{r.kind === 'clinic' ? 'Kurum' : 'Bağımsız uzman'}</td>
                  <td>{r.name}</td>
                  <td>
                    {r.used_at
                      ? `Kullanıldı ${fmtDate(r.used_at)}`
                      : `Son gün ${fmtDate(r.expires_at)}`}
                  </td>
                  <td>
                    {usable && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void navigator.clipboard?.writeText(joinLink(r.code))}
                      >
                        Bağlantıyı kopyala
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </fieldset>
  );
}

const ROLE_ORDER: Role[] = ['owner', 'admin', 'expert', 'secretary', 'client'];

function InviteForm({
  workspaceId,
  onCreated,
  title,
}: {
  workspaceId: string;
  onCreated: () => void;
  title: string;
}) {
  const defaultDays = useSetting('team.invite_valid_days', { workspaceId });
  const [role, setRole] = useState<Role>('client');
  const [maxUses, setMaxUses] = useState('1');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (defaultDays !== undefined) setDays(String(defaultDays));
  }, [defaultDays]);

  async function create() {
    const uses = maxUses.trim() === '' ? null : Number(maxUses);
    const d = Number(days);
    if (uses !== null && (!Number.isInteger(uses) || uses < 1))
      return setMsg({
        kind: 'error',
        text: 'Kullanım sayısı 1 ya da daha büyük bir tam sayı olmalı (boş = sınırsız).',
      });
    if (!Number.isInteger(d) || d < 1 || d > 365)
      return setMsg({ kind: 'error', text: 'Geçerlilik 1–365 gün olmalı.' });
    setBusy(true);
    const { data, error } = await supabase
      .from('workspace_invites')
      .insert({
        workspace_id: workspaceId,
        role,
        max_uses: uses,
        expires_at: new Date(Date.now() + d * 86_400_000).toISOString(),
      })
      .select('code')
      .single();
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Oluşturulamadı: ${error.message}` });
    setMsg({ kind: 'ok', text: `Yeni kod: ${data.code}` });
    onCreated();
  }

  return (
    <fieldset className="card stack">
      <legend>{title}</legend>
      <div className="row">
        <label>
          Rol
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {INVITABLE.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kaç kişi kullanabilir
          <input
            inputMode="numeric"
            value={maxUses}
            placeholder="sınırsız"
            onChange={(e) => setMaxUses(e.target.value)}
          />
        </label>
        <label>
          Geçerlilik (gün)
          <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
      </div>
      {role === 'expert' && (
        <p className="muted">
          Uzman davetini kullanacak kişinin önce uzman profilini (unvan) tamamlaması gerekir.
        </p>
      )}
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void create()}>
          Kod oluştur
        </button>
        {msg && <span className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</span>}
      </div>
    </fieldset>
  );
}

function InviteList({ invites, onChanged }: { invites: Invite[]; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  if (invites.length === 0) return null;

  // İptal = süreyi şimdiye çekmek: kod geçmişte ve denetim kaydında kalır.
  async function revoke(id: string) {
    const { error: e } = await supabase
      .from('workspace_invites')
      .update({ expires_at: new Date().toISOString() })
      .eq('id', id);
    setError(e ? `İptal edilemedi: ${e.message}` : null);
    onChanged();
  }

  return (
    <fieldset className="card stack">
      <legend>Davet kodları</legend>
      {error && <p className="error">{error}</p>}
      <table className="table">
        <thead>
          <tr>
            <th>Kod</th>
            <th>Rol</th>
            <th>Kullanım</th>
            <th>Son gün</th>
            <th>Durum</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {invites.map((i) => {
            const st = inviteState(i);
            return (
              <tr key={i.id} className={st.usable ? '' : 'muted'}>
                <td>
                  <code>{i.code}</code>
                </td>
                <td>{ROLE_LABEL[i.role]}</td>
                <td>
                  {i.uses} / {i.max_uses ?? '∞'}
                </td>
                <td>{fmtDate(i.expires_at)}</td>
                <td>{st.label}</td>
                <td className="row">
                  {st.usable && (
                    <>
                      <button
                        type="button"
                        className="link"
                        onClick={() => void navigator.clipboard?.writeText(joinLink(i.code))}
                      >
                        Bağlantıyı kopyala
                      </button>
                      <ConfirmButton label="İptal et" onConfirm={() => revoke(i.id)} />
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </fieldset>
  );
}

function MemberList({
  title,
  people,
  onChanged,
}: {
  title: string;
  people: { info: MemberRow; rows: MemberRow[] }[];
  onChanged: () => void;
}) {
  const { session, current } = useAuth();
  const wsId = current?.id;
  const [error, setError] = useState<string | null>(null);
  if (people.length === 0 || !wsId) return null;

  async function setStatus(r: MemberRow, status: MemberRow['status']) {
    const { error: e } = await supabase
      .from('workspace_members')
      .update({ status })
      .match({ workspace_id: wsId, user_id: r.user_id, role: r.role });
    setError(e ? e.message : null);
    onChanged();
  }
  /** Telefonunu kaybeden kişi için: doğrulama uygulaması bağlantısını siler (denetim kaydı tutulur). */
  async function resetMfa(r: MemberRow) {
    const { data, error: e } = await supabase.rpc('reset_member_mfa', {
      p_workspace_id: wsId,
      p_user_id: r.user_id,
    });
    setError(
      e
        ? 'Sıfırlanamadı. Yöneticilerin iki adımlı girişini yalnız platform sıfırlayabilir.'
        : data
          ? null
          : 'Bu kişide iki adımlı giriş kurulu değil.',
    );
  }
  async function remove(r: MemberRow) {
    const { error: e } = await supabase
      .from('workspace_members')
      .delete()
      .match({ workspace_id: wsId, user_id: r.user_id, role: r.role });
    setError(e ? e.message : null);
    onChanged();
  }

  return (
    <fieldset className="card stack">
      <legend>{title}</legend>
      {error && <p className="error">{error}</p>}
      <table className="table">
        <thead>
          <tr>
            <th>Kişi</th>
            <th>Rol</th>
            <th>Katılım</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {people.flatMap(({ info, rows }) =>
            rows.map((r, idx) => (
              <tr key={`${r.user_id}-${r.role}`} className={r.status === 'active' ? '' : 'muted'}>
                <td>
                  {idx === 0 && (
                    <>
                      <strong>{info.display_name || '(adsız)'}</strong>
                      <br />
                      <small className="muted">{info.email}</small>
                    </>
                  )}
                </td>
                <td>
                  {ROLE_LABEL[r.role]}
                  {r.status === 'suspended' && <small> · askıda</small>}
                </td>
                <td>{fmtDate(r.joined_at)}</td>
                <td className="row">
                  {r.user_id !== session?.user.id &&
                    (r.status === 'active' ? (
                      <ConfirmButton
                        label="Askıya al"
                        onConfirm={() => setStatus(r, 'suspended')}
                      />
                    ) : (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void setStatus(r, 'active')}
                      >
                        Etkinleştir
                      </button>
                    ))}
                  {r.user_id !== session?.user.id && (
                    <ConfirmButton label="Rolü kaldır" onConfirm={() => remove(r)} />
                  )}
                  {idx === 0 && r.user_id !== session?.user.id && r.role !== 'client' && (
                    <ConfirmButton
                      label="İki adımlı girişi sıfırla"
                      onConfirm={() => resetMfa(r)}
                    />
                  )}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      <p className="muted">
        Askıya alınan kişi bu klinikte hiçbir şey göremez; geçmiş kayıtları silinmez.
      </p>
    </fieldset>
  );
}
