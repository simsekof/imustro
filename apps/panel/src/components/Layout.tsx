import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { navFor } from '../nav';
import { ErrorBoundary } from './ErrorBoundary';

export function Layout() {
  const { roles, session, signOut, workspaces, current, selectWorkspace } = useAuth();
  const items = navFor(roles);
  const { pathname } = useLocation();
  const staffSpaces = workspaces.filter((w) => w.roles.some((r) => r !== 'client'));
  return (
    <div className="shell">
      <header className="topbar">
        <strong>{current?.brand.displayName ?? 'Imustro'}</strong>
        {staffSpaces.length > 1 && (
          <label className="row">
            <span className="muted">Çalışma alanı</span>
            <select value={current?.id ?? ''} onChange={(e) => selectWorkspace(e.target.value)}>
              {staffSpaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.brand.displayName}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="muted">{session?.user.email}</span>
        <button type="button" className="link" onClick={() => void signOut()}>
          Çıkış
        </button>
      </header>
      <nav className="sidenav" aria-label="Ana menü">
        {items.map((n) => (
          <NavLink key={n.path} to={n.path} end={n.path === '/'}>
            {n.label}
            {n.comingIn && <small className="muted"> · {n.comingIn}</small>}
          </NavLink>
        ))}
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
