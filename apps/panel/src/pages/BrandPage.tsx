import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';

interface Brand {
  display_name: string;
  primary_color: string;
  accent_color: string;
  welcome_text: string;
}

const HEX = /^#[0-9a-f]{6}$/;

/**
 * Marka: danışan uygulamasında ve panelde görünen ad, renkler, karşılama metni.
 * Logo yükleme medya depolaması (R2) bağlandığında eklenecek.
 */
export function BrandPage() {
  const { current, reload } = useAuth();
  const wsId = current?.id ?? null;
  const [brand, setBrand] = useState<Brand | null>(null);
  const [saved, setSaved] = useState<Brand | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!wsId) return;
    void supabase
      .from('workspace_branding')
      .select('display_name, primary_color, accent_color, welcome_text')
      .eq('workspace_id', wsId)
      .single()
      .then(({ data, error }) => {
        if (error) setMsg({ kind: 'error', text: error.message });
        setBrand(data as Brand);
        setSaved(data as Brand);
      });
  }, [wsId]);

  if (!brand) return <p className="muted">Yükleniyor…</p>;
  const set = (patch: Partial<Brand>) => {
    setBrand({ ...brand, ...patch });
    setMsg(null);
  };
  const dirty = JSON.stringify(brand) !== JSON.stringify(saved);

  async function save() {
    if (!brand || !wsId) return;
    const name = brand.display_name.trim();
    if (name.length < 1 || name.length > 80)
      return setMsg({ kind: 'error', text: 'Görünen ad 1–80 karakter olmalı.' });
    if (!HEX.test(brand.primary_color) || !HEX.test(brand.accent_color))
      return setMsg({ kind: 'error', text: 'Renkler #rrggbb biçiminde olmalı.' });
    if (brand.welcome_text.length > 500)
      return setMsg({ kind: 'error', text: 'Karşılama metni en çok 500 karakter.' });
    setBusy(true);
    const next = { ...brand, display_name: name };
    const { error } = await supabase
      .from('workspace_branding')
      .update(next)
      .eq('workspace_id', wsId);
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Kaydedilemedi: ${error.message}` });
    setSaved(next);
    setBrand(next);
    setMsg({
      kind: 'ok',
      text: 'Kaydedildi. Danışanlar uygulamayı bir sonraki açışta yeni görünümü görür.',
    });
    reload();
  }

  return (
    <section className="stack">
      <h1>Marka</h1>
      <p className="muted">
        Danışanlarınız uygulamada kliniğinizin adını ve renklerini görür. Panelin vurgu rengi de
        buradan gelir.
      </p>
      <div className="brand-grid">
        <fieldset className="card stack">
          <legend>Görünüm</legend>
          <label>
            Görünen ad
            <input
              value={brand.display_name}
              maxLength={80}
              onChange={(e) => set({ display_name: e.target.value })}
            />
          </label>
          <div className="row">
            <label>
              Ana renk
              <input
                type="color"
                value={brand.primary_color}
                onChange={(e) => set({ primary_color: e.target.value.toLowerCase() })}
              />
            </label>
            <label>
              İkincil renk
              <input
                type="color"
                value={brand.accent_color}
                onChange={(e) => set({ accent_color: e.target.value.toLowerCase() })}
              />
            </label>
          </div>
          <label>
            Karşılama metni (isteğe bağlı)
            <textarea
              rows={3}
              maxLength={500}
              value={brand.welcome_text}
              onChange={(e) => set({ welcome_text: e.target.value })}
            />
            <small className="muted">{brand.welcome_text.length}/500</small>
          </label>
          <p className="muted">Logo yükleme, medya depolaması bağlandığında eklenecek.</p>
          <div className="row">
            <button type="button" disabled={busy || !dirty} onClick={() => void save()}>
              Kaydet
            </button>
            {msg && <span className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</span>}
          </div>
        </fieldset>
        <BrandPreview brand={brand} />
      </div>
    </section>
  );
}

/** Danışan uygulamasındaki "Bu hafta" ekranının sade bir önizlemesi. */
function BrandPreview({ brand }: { brand: Brand }) {
  return (
    <figure className="phone" aria-label="Danışan uygulaması önizlemesi">
      <div className="phone-top" style={{ background: brand.primary_color }}>
        <small>{brand.display_name || 'Klinik adı'}</small>
        <strong>Bu hafta</strong>
      </div>
      <div className="phone-body">
        {brand.welcome_text && <p className="phone-welcome">{brand.welcome_text}</p>}
        <div className="phone-card">
          <small className="muted">Hafta 1</small>
          <strong>Örnek konu</strong>
          <span className="phone-pill" style={{ background: brand.accent_color }}>
            Bugünün içeriği
          </span>
        </div>
        <div className="phone-btn" style={{ background: brand.primary_color }}>
          Devam et
        </div>
      </div>
      <figcaption className="muted">Önizleme</figcaption>
    </figure>
  );
}
