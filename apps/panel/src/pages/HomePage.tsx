import { useAuth } from '../auth/AuthProvider';

const ROLE_LABEL = {
  owner: 'Sahip',
  admin: 'Yönetici',
  expert: 'Uzman',
  client: 'Danışan',
} as const;

const KIND_LABEL = { platform: 'Platform', clinic: 'Klinik', solo: 'Bağımsız uzman' } as const;

export function HomePage() {
  const { roles, current, isPlatformAdmin } = useAuth();
  return (
    <section className="stack">
      <h1>Genel bakış</h1>
      {current && (
        <p>
          <strong>{current.brand.displayName}</strong>{' '}
          <span className="muted">({KIND_LABEL[current.kind]})</span>
          <br />
          Bu alandaki rolleriniz: <strong>{roles.map((r) => ROLE_LABEL[r]).join(', ')}</strong>
          {isPlatformAdmin && <span className="muted"> · Platform yöneticisi</span>}
        </p>
      )}
      <p className="muted">
        Ekranlar sırasıyla ilgili aşamalarda eklenecek. Her şey seçili çalışma alanı içinde görünür;
        başka kliniklerin verisi veritabanı düzeyinde ayrıdır.
      </p>
    </section>
  );
}
