import { CallApi, CallView, fmtShortCode, type JoinInfo, takeCodeFromHash } from '@imustro/call';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';

const api = new CallApi(`${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/call`);

/**
 * Görüşme sayfası.
 * - Telefondan: uygulama tek kullanımlık kodu ve dönüş adresini `#k=…&r=…` ile verir;
 *   sayfa okuyup adresten siler.
 * - Bilgisayardan: kod yoksa danışan telefonundaki kısa kodu buraya yazar.
 */
export function App() {
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'ended' | 'left' | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function join(c: string) {
    setBusy(true);
    setError(null);
    try {
      setInfo(await api.join(c));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Görüşmeye bağlanılamadı.');
    }
    setBusy(false);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnız ilk açılışta bir kez çalışır
  useEffect(() => {
    const h = takeCodeFromHash(window.location, window.history);
    setBack(h.back);
    if (h.code) void join(h.code);
    else setTyping(true);
  }, []);

  if (done)
    return (
      <Center>
        <h1>{done === 'ended' ? 'Görüşmen tamamlandı' : 'Görüşmeden ayrıldın'}</h1>
        {done === 'left' && <p>Yeniden girmek için uygulamadaki düğmeyi kullanabilirsin.</p>}
        {back && !info?.desktop ? (
          <a className="ic-bt" href={back}>
            Uygulamaya dön
          </a>
        ) : (
          <p>Bu pencereyi kapatabilirsin. Notunu uygulamadan ekleyebilirsin.</p>
        )}
      </Center>
    );
  if (info) return <CallView api={api} info={info} onEnded={setDone} />;
  if (typing) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void join(code);
    };
    return (
      <Center>
        <h1>Görüşmeye katıl</h1>
        <p>
          Telefonundaki uygulamada "Görüşmeye katıl" kartından <b>Bilgisayardan katıl</b>'a bas ve
          gördüğün kodu buraya yaz.
        </p>
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            aria-label="Kod"
            value={fmtShortCode(code)}
            onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 8))}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="ABCD-EFGH"
            style={{
              font: '700 28px/1.2 ui-monospace, monospace',
              letterSpacing: 4,
              textAlign: 'center',
              padding: 12,
              borderRadius: 12,
              border: '1px solid #e2e4e1',
              width: 260,
            }}
          />
          <button type="submit" className="ic-bt" disabled={busy || code.length < 8}>
            {busy ? 'Bağlanıyor…' : 'Devam'}
          </button>
        </form>
        {error && (
          <p className="ic-err" role="alert">
            {error}
          </p>
        )}
      </Center>
    );
  }
  if (error)
    return (
      <Center>
        <p>{error}</p>
        {back && (
          <a className="ic-bt" href={back}>
            Uygulamaya dön
          </a>
        )}
      </Center>
    );
  return <Center>Bağlanıyor…</Center>;
}

function Center({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: 24,
        boxSizing: 'border-box',
        font: '16px/1.4 system-ui, sans-serif',
        color: '#161a18',
        maxWidth: 560,
        margin: '0 auto',
      }}
    >
      {children}
    </div>
  );
}
