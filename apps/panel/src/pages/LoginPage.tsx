import { type FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (forgot) {
      // Hesap olsun olmasın aynı yanıt verilir (e-posta adresi yoklanamasın).
      await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/sifre-yenile`,
      });
      setSent(true);
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError('E-posta veya şifre hatalı.');
    }
    setBusy(false);
  }

  return (
    <main className="login">
      <section className="login-side">
        <span className="row" style={{ fontWeight: 800, fontSize: '1.1rem' }}>
          <span className="av sq" style={{ background: '#fff', color: 'var(--brand)' }}>
            I
          </span>
          Imustro
        </span>
        <div className="stack">
          <h1>Danışanlarınızla aradaki yol, tek ekranda.</h1>
          <p>
            Görüşmeler, programlar, ölçekler ve ödevler bir arada. Klinikler ve uzmanlar için panel.
          </p>
        </div>
        <span className="privacy-note" style={{ color: 'rgb(255 255 255 / 0.7)' }}>
          Seans içeriği ve danışan notları yalnız danışanın kendi uzmanına görünür.
        </span>
      </section>
      <div className="login-main">
        <form className="card stack" onSubmit={submit}>
          <div>
            <h1 style={{ fontSize: '1.5rem' }}>Hoş geldiniz</h1>
            <span className="muted">Panel hesabınızla giriş yapın.</span>
          </div>
          <label>
            E-posta
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {!forgot && (
            <label>
              Şifre
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {error && <p className="error">{error}</p>}
          {sent ? (
            <p className="ok">
              Bu adresle bir hesap varsa şifre yenileme bağlantısı gönderildi. E-postanızı kontrol
              edin.
            </p>
          ) : (
            <button type="submit" disabled={busy}>
              {busy ? 'Bekleyin…' : forgot ? 'Yenileme bağlantısı gönder' : 'Giriş yap'}
            </button>
          )}
          <button
            type="button"
            className="link"
            onClick={() => {
              setForgot(!forgot);
              setSent(false);
              setError(null);
            }}
          >
            {forgot ? 'Girişe dön' : 'Şifremi unuttum'}
          </button>
        </form>
      </div>
    </main>
  );
}
