import type { Role } from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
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

const INVITABLE: readonly Role[] = ['client', 'expert', 'admin'];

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

  const load = useCallback(async () => {
    if (!wsId) return;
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

  return (
    <section className="stack">
      <h1>Ekip ve davetler</h1>
      <p className="muted">
        Yeni kişiler davet koduyla katılır: kodu kişiye iletin, kişi uygulamada ya da panelde kodu
        girer. Kodun hangi rolü vereceğini siz seçersiniz.
      </p>
      {error && <p className="error">{error}</p>}
      {wsId && <InviteForm workspaceId={wsId} onCreated={load} />}
      <InviteList invites={invites} onChanged={load} />
      <MemberList title={`Ekip (${staff.length})`} people={staff} onChanged={load} />
      <MemberList title={`Danışanlar (${clients.length})`} people={clients} onChanged={load} />
    </section>
  );
}

const ROLE_ORDER: Role[] = ['owner', 'admin', 'expert', 'client'];

function InviteForm({ workspaceId, onCreated }: { workspaceId: string; onCreated: () => void }) {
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
      <legend>Yeni davet kodu</legend>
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
                        onClick={() => void navigator.clipboard?.writeText(i.code)}
                      >
                        Kopyala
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

/** Tarayıcı penceresi açmadan iki adımlı onay. */
function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button
      type="button"
      className="link danger"
      onClick={() => {
        setArmed(false);
        void onConfirm();
      }}
    >
      Emin misiniz? {label}
    </button>
  ) : (
    <button type="button" className="link" onClick={() => setArmed(true)}>
      {label}
    </button>
  );
}
