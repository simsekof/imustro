import { type FormEvent, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';

/**
 * Şifre sıfırlama bağlantısıyla gelinen sayfa (panel ve mobil kullanıcıları için
 * ortak). Bağlantı geçici bir oturum açar; burada yeni şifre belirlenir.
 */
export function ResetPasswordPage() {
  const { session, endRecovery, roles } = useAuth();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError('Şifre en az 8 karakter olmalı.');
    if (password !== again) return setError('İki şifre aynı değil.');
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError('Şifre değiştirilemedi. Bağlantının süresi dolmuş olabilir.');
    setDone(true);
  }

  const staff = roles.some((r) => r !== 'client');
  return (
    <main className="login">
      <div className="login-main">
        <form className="card stack" onSubmit={submit}>
          <h1 style={{ fontSize: '1.5rem' }}>Yeni şifre</h1>
          {!session && (
            <p className="muted">
              Bağlantı açılıyor… Bu yazı kalırsa bağlantının süresi dolmuştur; yeniden "Şifremi
              unuttum" deyin.
            </p>
          )}
          {session && !done && (
            <>
              <label>
                Yeni şifre
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label>
                Yeni şifre (tekrar)
                <input
                  type="password"
                  autoComplete="new-password"
                  value={again}
                  onChange={(e) => setAgain(e.target.value)}
                />
              </label>
              {error && <p className="error">{error}</p>}
              <button type="submit" disabled={busy}>
                {busy ? 'Kaydediliyor…' : 'Şifreyi kaydet'}
              </button>
            </>
          )}
          {done && (
            <>
              <p className="ok">Şifren değişti.</p>
              {staff ? (
                <button type="button" onClick={endRecovery}>
                  Panele geç
                </button>
              ) : (
                <p className="muted">Artık uygulamaya yeni şifrenle girebilirsin.</p>
              )}
            </>
          )}
        </form>
      </div>
    </main>
  );
}
