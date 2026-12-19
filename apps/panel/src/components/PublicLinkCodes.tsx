import { useEffect, useState } from 'react';
import { buttonHtml, embedCode, publicUrl } from '../lib/publicBooking';
import { supabase } from '../lib/supabase';

/** Bağlantı, buton ve gömme kodu: üçü de kopyalanabilir. */
export function PublicLinkCodes({ slug, expertId }: { slug: string; expertId?: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const items = [
    {
      k: 'link',
      label: 'Bağlantı',
      hint: 'Instagram, WhatsApp, e-posta imzası…',
      v: publicUrl(slug, expertId),
    },
    {
      k: 'button',
      label: 'Buton kodu',
      hint: 'Sitenize "Randevu al" butonu ekler; sayfa yeni sekmede açılır.',
      v: buttonHtml(slug, expertId),
    },
    {
      k: 'embed',
      label: 'Gömme kodu',
      hint: 'Sayfa sitenizin içinde açılır. Sitenizin adresini Ayarlar › Web sitesinden randevu bölümüne ekleyin.',
      v: embedCode(slug, expertId),
    },
  ];
  return (
    <div className="stack tight">
      {items.map((i) => (
        <div key={i.k} className="stack tight">
          <strong>{i.label}</strong>
          <small className="muted">{i.hint}</small>
          <div className="row">
            <input
              readOnly
              value={i.v}
              onFocus={(e) => e.currentTarget.select()}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(i.v).then(() => setCopied(i.k))}
            >
              {copied === i.k ? 'Kopyalandı' : 'Kopyala'}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Profilim: uzmanın kendi randevu bağlantısı. Klinik sayfayı açmamışsa ya da uzman
 * listede görünmüyorsa nedenini söyler.
 */
export function MyPublicLinkCard({ slug, me }: { slug: string; me: string }) {
  const [state, setState] = useState<'loading' | 'off' | 'hidden' | 'on'>('loading');
  useEffect(() => {
    void supabase.rpc('public_booking_info', { p_slug: slug }).then(({ data }) => {
      const info = data as { experts: { id: string }[] } | null;
      setState(!info ? 'off' : info.experts.some((e) => e.id === me) ? 'on' : 'hidden');
    });
  }, [slug, me]);
  if (state === 'loading') return null;
  return (
    <fieldset className="card stack">
      <legend>Randevu bağlantım</legend>
      {state === 'off' && (
        <p className="muted" style={{ margin: 0 }}>
          Web sitesinden randevu sayfası bu alanda kapalı (yönetici Klinik › Randevu sayfası'ndan
          açar).
        </p>
      )}
      {state === 'hidden' && (
        <p className="muted" style={{ margin: 0 }}>
          Sayfada görünmüyorsunuz: Ajanda'da "Kendi randevu saatlerim" tanımlı olmalı ve
          Ayarlarım'da "Randevu sayfasında görüneyim" açık olmalı.
        </p>
      )}
      {state === 'on' && (
        <>
          <p className="muted" style={{ margin: 0 }}>
            Bu bağlantıdan gelen kişi doğrudan sizin boş saatlerinizi görür; istekler Ajanda'ya
            düşer.
          </p>
          <PublicLinkCodes slug={slug} expertId={me} />
        </>
      )}
    </fieldset>
  );
}
