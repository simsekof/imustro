import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ROLE_LABEL } from '../lib/labels';
import { supabase } from '../lib/supabase';
import { useMyName } from '../lib/useMyName';
import { isStaff, type NavItem, navFor } from '../nav';
import { ErrorBoundary } from './ErrorBoundary';
import { Avatar, Icon } from './ui';

export function Layout() {
  const { roles, session, signOut, workspaces, current, selectWorkspace } = useAuth();
  const items = navFor(roles, current?.kind);
  const { pathname } = useLocation();
  const staffSpaces = workspaces.filter((w) => w.roles.some((r) => r !== 'client'));
  const me = session?.user.id ?? '';
  const myName = useMyName(me);
  const [unread, setUnread] = useState(0);
  const staff = isStaff(roles);

  // Okunmamış mesaj rozeti: yalnız sayı (head isteği), sayfa değişince tazelenir.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname bilerek tetikleyici
  useEffect(() => {
    if (!me || !staff) return;
    void supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('expert_id', me)
      .neq('sender_id', me)
      .is('read_at', null)
      .then(({ count }) => setUnread(count ?? 0));
  }, [me, staff, pathname]);

  const groups: { name: NavItem['group']; items: NavItem[] }[] = [];
  for (const n of items) {
    const g = groups.find((x) => x.name === n.group);
    if (g) g.items.push(n);
    else groups.push({ name: n.group, items: [n] });
  }
  const brandName = current?.brand.displayName ?? 'Imustro';
  const myRoles = (current?.roles ?? []).filter((r) => r !== 'client');

  return (
    <div className="shell">
      <nav className="sidenav" aria-label="Ana menü">
        <div className="side-brand">
          <span className="logo" aria-hidden="true">
            {brandName.charAt(0).toLocaleUpperCase('tr')}
          </span>
          <div>
            <b>{brandName}</b>
            {staffSpaces.length > 1 ? (
              <select
                aria-label="Çalışma alanı"
                value={current?.id ?? ''}
                onChange={(e) => selectWorkspace(e.target.value)}
              >
                {staffSpaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.brand.displayName}
                  </option>
                ))}
              </select>
            ) : (
              <small>{myRoles.map((r) => ROLE_LABEL[r]).join(' · ')}</small>
            )}
          </div>
        </div>
        {groups.map((g, i) => (
          <div key={g.name} style={{ display: 'contents' }}>
            {i > 0 && <span className="side-group">{g.name}</span>}
            {g.items.map((n) => (
              <NavLink key={n.path} to={n.path} end={n.path === '/'}>
                <Icon name={n.icon} />
                {n.label}
                {n.path === '/mesajlar' && unread > 0 && (
                  <em className="badge">
                    {unread}
                    <span className="sr-only"> okunmamış</span>
                  </em>
                )}
                {n.comingIn && <small>{n.comingIn}</small>}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="side-user">
          <Avatar name={myName || session?.user.email || '?'} id={me} size="sm" />
          <div>
            <b title={session?.user.email}>{myName || session?.user.email}</b>
            <button type="button" className="link" onClick={() => void signOut()}>
              Çıkış
            </button>
          </div>
        </div>
      </nav>
      <main className="content">
        {/* Sayfa düzeyinde koruma; başka sayfaya geçince sıfırlanır. */}
        <ErrorBoundary key={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
