import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { PublicLinkCodes } from '../components/PublicLinkCodes';
import { PublicRequests } from '../components/PublicRequests';
import { PageHead } from '../components/ui';
import { publicUrl } from '../lib/publicBooking';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

interface Expert {
  id: string;
  name: string;
}

/**
 * Klinik yöneticisi: web sitesinden randevu sayfasını açar/kapatır, bağlantıyı,
 * buton ve gömme kodunu alır, gelen istekleri görür. Ayrıntılı kurallar Ayarlar'da.
 */
export function PublicBookingSetupPage() {
  const { current } = useAuth();
  const ws = current?.id ?? null;
  const saved = useSetting('booking.public_enabled', { workspaceId: ws });
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [experts, setExperts] = useState<Expert[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = enabled ?? saved;
  const slug = current?.slug ?? '';

  useEffect(() => {
    if (!on || !slug) {
      setExperts(null);
      return;
    }
    void supabase.rpc('public_booking_info', { p_slug: slug }).then(({ data }) => {
      setExperts(((data as { experts?: Expert[] } | null)?.experts ?? []) as Expert[]);
    });
  }, [on, slug]);

  if (!ws || !current) return null;

  async function toggle(value: boolean) {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase
      .from('settings')
      .insert({ key: 'booking.public_enabled', scope: 'workspace', workspace_id: ws, value });
    setBusy(false);
    if (e) return setError(`Kaydedilemedi: ${e.message}`);
    setEnabled(value);
  }

  return (
    <section className="stack">
      <PageHead title="Randevu sayfası" />
      <p className="muted" style={{ margin: 0 }}>
        Kliniğinizin sitesinden ya da bir bağlantıdan gelen kişiler boş saat seçip randevu isteği
        gönderir.
      </p>
      <fieldset className="card stack">
        <legend>Durum</legend>
        <p style={{ margin: 0 }}>
          {on === undefined
            ? 'Yükleniyor…'
            : on
              ? 'Açık: sayfa istek alıyor.'
              : 'Kapalı: bağlantı açılınca "Randevu sayfası kapalı" yazar.'}
        </p>
        <ul className="muted" style={{ margin: 0 }}>
          <li>Gelen her şey bir istektir; siz ya da uzman onaylayınca randevu olur.</li>
          <li>
            Onaylayınca kişi danışan olarak kaydedilir (aynı telefonla kayıtlı danışan varsa ona
            bağlanır) ve uygulamaya davet bağlantısını WhatsApp ile gönderebilirsiniz.
          </li>
          <li>
            Sayfada yalnız uygun saati tanımlı ve listede görünmeyi kapatmamış uzmanlar çıkar.
          </li>
          <li>Kişi sayfada KVKK aydınlatma metnini onaylar (Onam metinleri'nden gelir).</li>
        </ul>
        <div className="row">
          {on !== undefined && (
            <button type="button" disabled={busy} onClick={() => void toggle(!on)}>
              {on ? 'Sayfayı kapat' : 'Sayfayı aç'}
            </button>
          )}
          <Link to="/ayarlar?sekme=sessions&alt=Web%20sitesinden%20randevu">
            Kurallar (kaç gün ileri, günlük sınır, gömülebilecek siteler)
          </Link>
        </div>
        {error && <p className="error">{error}</p>}
      </fieldset>

      {on && slug && (
        <>
          <fieldset className="card stack">
            <legend>Tüm klinik için</legend>
            <p className="muted" style={{ margin: 0 }}>
              Kişi önce uzmanı seçer.{' '}
              <a href={publicUrl(slug)} target="_blank" rel="noopener">
                Sayfayı aç
              </a>
            </p>
            <PublicLinkCodes slug={slug} />
          </fieldset>
          <fieldset className="card stack">
            <legend>Uzman uzman bağlantılar</legend>
            {experts === null ? (
              <p className="muted">Yükleniyor…</p>
            ) : experts.length === 0 ? (
              <p className="muted">
                Sayfada görünen uzman yok. Uzmanların Ajanda'da "Kendi randevu saatlerim" tanımlı
                olmalı.
              </p>
            ) : (
              experts.map((x) => (
                <details key={x.id}>
                  <summary>{x.name}</summary>
                  <PublicLinkCodes slug={slug} expertId={x.id} />
                </details>
              ))
            )}
          </fieldset>
        </>
      )}

      <PublicRequests workspaceId={ws} />
    </section>
  );
}
