import { CallApi, CallView, type JoinInfo, takeCodeFromHash } from '@imustro/call';
import { type ReactNode, useEffect, useState } from 'react';

const api = new CallApi(`${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/call`);

/**
 * Görüşme sayfası. Uygulama/panel tek kullanımlık kodu adresin `#k=` kısmına
 * koyar; sayfa onu okuyup adresten siler ve görüşme sırrına çevirir. Sayfa
 * yenilenirse kod tekrar kullanılamaz: uygulamadan yeniden katılınır.
 */
export function App() {
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'ended' | 'left' | null>(null);

  useEffect(() => {
    const code = takeCodeFromHash(window.location, window.history);
    if (!code) {
      setError(
        'Bu bağlantı geçersiz ya da daha önce kullanıldı. Uygulamadaki "Görüşmeye katıl" düğmesiyle yeniden gir.',
      );
      return;
    }
    api
      .join(code)
      .then(setInfo, (e: unknown) =>
        setError(e instanceof Error ? e.message : 'Görüşmeye bağlanılamadı.'),
      );
  }, []);

  const back = info ? `imustro://gorusme-bitti?r=${info.appointmentId}` : 'imustro://';
  if (done)
    return (
      <Center>
        <h1>{done === 'ended' ? 'Görüşmen tamamlandı' : 'Görüşmeden ayrıldın'}</h1>
        {done === 'left' && <p>Yeniden girmek için uygulamadaki düğmeyi kullanabilirsin.</p>}
        <a className="ic-bt" href={back}>
          Uygulamaya dön
        </a>
      </Center>
    );
  if (error)
    return (
      <Center>
        <p>{error}</p>
        <a className="ic-bt" href="imustro://">
          Uygulamaya dön
        </a>
      </Center>
    );
  if (!info) return <Center>Bağlanıyor…</Center>;
  return <CallView api={api} info={info} onEnded={setDone} />;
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
      }}
    >
      {children}
    </div>
  );
}
