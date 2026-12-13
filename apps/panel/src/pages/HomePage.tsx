import { useAuth } from '../auth/AuthProvider';
import { KIND_LABEL, ROLE_LABEL } from '../lib/labels';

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
