import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { navFor } from '../nav';

export function Layout() {
  const { roles, session, signOut } = useAuth();
  const items = navFor(roles);
  return (
    <div className="shell">
      <header className="topbar">
        <strong>Imustro</strong>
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
        <Outlet />
      </main>
    </div>
  );
}
