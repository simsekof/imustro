import { type FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';

/**
 * İki adımlı giriş: Supabase Auth'un TOTP özelliği (Google Authenticator,
 * Microsoft Authenticator vb.). SMS kullanılmaz, ek maliyeti yok.
 */

const codeOk = (c: string) => /^\d{6}$/.test(c);

/** Doğrulama uygulamasını bağlama: karekod + 6 haneli kodla onay. */
export function MfaSetup({ onDone }: { onDone: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setError(null);
    setBusy(true);
    // Yarım kalmış (onaylanmamış) eski kurulum varsa temizlenir.
    const { data: list } = await supabase.auth.mfa.listFactors();
    for (const f of list?.all ?? []) {
      if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `Imustro ${new Date().toISOString().slice(0, 10)}`,
    });
    setBusy(false);
    if (error || !data) return setError('Kurulum başlatılamadı. Biraz sonra yeniden deneyin.');
    setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!factor) return;
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: code.trim(),
    });
    setBusy(false);
    if (error) return setError('Kod doğru değil. Uygulamadaki güncel kodu yazın.');
    onDone();
  }

  if (!factor) {
    return (
      <div className="stack">
        <p className="muted">
          Telefonunuza bir doğrulama uygulaması kurun (ör. Google Authenticator ya da Microsoft
          Authenticator). Girişte şifrenizin yanında bu uygulamadaki 6 haneli kod da istenir.
        </p>
        <div className="row">
          <button type="button" disabled={busy} onClick={() => void start()}>
            {busy ? 'Hazırlanıyor…' : 'Kurulumu başlat'}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={verify}>
      <p>1. Doğrulama uygulamasında "Hesap ekle"ye basıp bu karekodu okutun.</p>
      <img src={factor.qr} alt="Doğrulama uygulaması için karekod" width={180} height={180} />
      <p className="muted">
        Karekod okutamıyorsanız bu anahtarı elle girin: <code>{factor.secret}</code>
      </p>
      <label>
        2. Uygulamadaki 6 haneli kod
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="submit" disabled={busy || !codeOk(code)}>
          {busy ? 'Doğrulanıyor…' : 'Onayla ve aç'}
        </button>
      </div>
    </form>
  );
}

/** Profilim: iki adımlı girişin durumu, açma / kapatma. */
export function MfaSettings({ required }: { required: boolean }) {
  const { refreshAal } = useAuth();
  const [factorId, setFactorId] = useState<string | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    void version;
    void supabase.auth.mfa.listFactors().then(({ data }) => setFactorId(data?.totp[0]?.id ?? null));
  }, [version]);

  async function turnOff() {
    if (!factorId) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) return setMsg('Kapatılamadı. Çıkış yapıp yeniden girdikten sonra deneyin.');
    setMsg('İki adımlı giriş kapatıldı.');
    setVersion((v) => v + 1);
    refreshAal();
  }

  if (factorId === undefined) return null;
  return (
    <fieldset className="card stack">
      <legend>İki adımlı giriş</legend>
      {factorId ? (
        <>
          <p>
            <b>Açık.</b> Girişte doğrulama uygulamanızdaki kod da istenir.
          </p>
          {required ? (
            <p className="muted">Kliniğiniz iki adımlı girişi zorunlu tuttuğu için kapatılamaz.</p>
          ) : (
            <div className="row">
              <button type="button" className="secondary" onClick={() => void turnOff()}>
                Kapat
              </button>
            </div>
          )}
        </>
      ) : setup ? (
        <MfaSetup
          onDone={() => {
            setSetup(false);
            setMsg('İki adımlı giriş açıldı.');
            setVersion((v) => v + 1);
            refreshAal();
          }}
        />
      ) : (
        <>
          <p className="muted">
            Şifreniz başkasının eline geçse bile hesabınıza girilemesin: girişte telefonunuzdaki
            doğrulama uygulamasından 6 haneli kod da istenir.
          </p>
          <div className="row">
            <button type="button" onClick={() => setSetup(true)}>
              İki adımlı girişi aç
            </button>
          </div>
        </>
      )}
      {msg && <span className="ok">{msg}</span>}
    </fieldset>
  );
}

/** Şifreden sonra kod ekranı (iki adımlı giriş açık olan hesap). */
export function MfaChallengePage() {
  const { refreshAal, signOut } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data } = await supabase.auth.mfa.listFactors();
    const factorId = data?.totp[0]?.id;
    const res = factorId
      ? await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
      : { error: new Error('no factor') };
    setBusy(false);
    if (res.error) return setError('Kod doğru değil. Uygulamadaki güncel kodu yazın.');
    refreshAal();
  }

  return (
    <main className="login">
      <div className="login-main">
        <form className="card stack" onSubmit={submit}>
          <div>
            <h1 style={{ fontSize: '1.5rem' }}>Doğrulama kodu</h1>
            <span className="muted">Doğrulama uygulamanızdaki 6 haneli kodu yazın.</span>
          </div>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            aria-label="Doğrulama kodu"
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          {error && <p className="error">{error}</p>}
          <button type="submit" disabled={busy || !codeOk(code)}>
            {busy ? 'Doğrulanıyor…' : 'Devam et'}
          </button>
          <button type="button" className="secondary" onClick={() => void signOut()}>
            Çıkış yap
          </button>
        </form>
      </div>
    </main>
  );
}

/** Klinik iki adımlı girişi zorunlu tuttu, kişide henüz kurulu değil. */
export function MfaRequiredPage() {
  const { refreshAal, signOut } = useAuth();
  return (
    <main className="login">
      <div className="login-main">
        <div className="card stack">
          <div>
            <h1 style={{ fontSize: '1.5rem' }}>İki adımlı giriş gerekli</h1>
            <span className="muted">
              Kliniğiniz, danışan bilgilerinin güvenliği için iki adımlı girişi zorunlu tutuyor.
              Devam etmek için bir kez kurmanız yeterli.
            </span>
          </div>
          <MfaSetup onDone={refreshAal} />
          <button type="button" className="secondary" onClick={() => void signOut()}>
            Çıkış yap
          </button>
        </div>
      </div>
    </main>
  );
}
