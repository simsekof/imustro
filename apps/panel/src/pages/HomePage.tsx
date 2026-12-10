import { useAuth } from '../auth/AuthProvider';

const ROLE_LABEL = {
  admin: 'Yönetici',
  expert: 'Uzman',
  org_admin: 'Kurum yöneticisi',
  client: 'Danışan',
} as const;

export function HomePage() {
  const { roles } = useAuth();
  return (
    <section className="stack">
      <h1>Genel bakış</h1>
      <p>
        Rolleriniz: <strong>{roles.map((r) => ROLE_LABEL[r]).join(', ')}</strong>
      </p>
      <p className="muted">
        Bu panel Aşama 0 iskeletidir. Ekranlar sırasıyla ilgili aşamalarda eklenecek.
      </p>
    </section>
  );
}
