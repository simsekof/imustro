import { type FormEvent, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ExpertFields, useMyExpert } from '../components/ExpertFields';
import { ROLE_LABEL } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface InviteInfo {
  type: 'member' | 'org';
  kind: 'clinic' | 'solo' | 'platform';
  role: 'owner' | 'admin' | 'expert' | 'secretary' | 'client';
  workspace?: string;
  name?: string;
}

const slugify = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/** Davet bağlantısı: /katil?kod=XXXX. Kayıt ya da giriş → (gerekirse uzman profili) → katıl. */
export function JoinPage() {
  const [params] = useSearchParams();
  const { session, reload } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState(params.get('kod') ?? '');
  const [info, setInfo] = useState<InviteInfo | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const expert = useMyExpert(session?.user.id ?? null);

  useEffect(() => {
    if (code.trim().length < 6) return setInfo(undefined);
    void supabase.rpc('check_invite', { p_code: code }).then(({ data }) => {
      setInfo((data as InviteInfo | null) ?? null);
    });
  }, [code]);

  const needsExpert = info && info.role === 'expert';
  const ready = session && info && (!needsExpert || expert.row);

  async function done(err: { message: string } | null) {
    if (err) return setError(err.message);
    reload();
    navigate('/');
  }

  return (
    <main className="center">
      <div className="card stack join">
        <h1>Imustro'ya katıl</h1>
        <label>
          Davet kodu
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </label>
        {info === null && <p className="error">Kod geçersiz ya da süresi dolmuş.</p>}
        {info && <p className="ok">{describe(info)}</p>}
        {info && !session && <AccountForm />}
        {session && needsExpert && !expert.loading && (
          <ExpertFields
            row={expert.row}
            onSaved={expert.reload}
            intro="Önce uzman profilinizi oluşturun."
          />
        )}
        {ready && info.type === 'member' && (
          <button
            type="button"
            onClick={async () =>
              done((await supabase.rpc('redeem_invite', { p_code: code })).error)
            }
          >
            Katıl
          </button>
        )}
        {ready && info.type === 'org' && (
          <OrgForm
            info={info}
            onSubmit={async (name, slug) =>
              done(
                (
                  await supabase.rpc('redeem_org_invite', {
                    p_code: code,
                    p_slug: slug,
                    p_name: name,
                  })
                ).error,
              )
            }
          />
        )}
        {info?.role === 'secretary' && (
          <p className="muted">
            Sekreter olarak randevuları yönetirsiniz; terapi bilgilerini görmezsiniz. İlk girişte
            gizlilik taahhüdünü onaylamanız istenir.
          </p>
        )}
        {info?.role === 'client' && (
          <p className="muted">Danışanlar katıldıktan sonra mobil uygulamayı kullanır.</p>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </main>
  );
}

function describe(i: InviteInfo): string {
  if (i.type === 'org')
    return i.kind === 'clinic'
      ? 'Kurum daveti: kurumunuzu açacak ve yöneticisi olacaksınız. Uzmanlarınızı sonra siz davet edersiniz.'
      : 'Bağımsız uzman daveti: kendi çalışma alanınızı açacaksınız.';
  return `${i.workspace} sizi ${ROLE_LABEL[i.role].toLocaleLowerCase('tr')} olarak davet ediyor.`;
}

function AccountForm() {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg({ ok: false, text: 'E-posta veya şifre hatalı.' });
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: name }, emailRedirectTo: window.location.href },
      });
      if (error) setMsg({ ok: false, text: error.message });
      else if (!data.session)
        setMsg({
          ok: true,
          text: 'E-postanıza onay bağlantısı gönderdik. Onayladıktan sonra bu sayfaya dönün.',
        });
    }
    setBusy(false);
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div className="row">
        <button
          type="button"
          className={mode === 'signup' ? '' : 'secondary'}
          onClick={() => setMode('signup')}
        >
          Hesap oluştur
        </button>
        <button
          type="button"
          className={mode === 'login' ? '' : 'secondary'}
          onClick={() => setMode('login')}
        >
          Hesabım var
        </button>
      </div>
      {mode === 'signup' && (
        <label>
          Ad soyad
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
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
      <label>
        Şifre
        <input
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          minLength={8}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <button type="submit" disabled={busy}>
        {mode === 'signup' ? 'Hesap oluştur' : 'Giriş yap'}
      </button>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
    </form>
  );
}

function OrgForm({
  info,
  onSubmit,
}: {
  info: InviteInfo;
  onSubmit: (name: string, slug: string) => Promise<void>;
}) {
  const [name, setName] = useState(info.name ?? '');
  const [slug, setSlug] = useState(slugify(info.name ?? ''));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onSubmit(name.trim(), slug);
        setBusy(false);
      }}
    >
      <label>
        {info.kind === 'clinic' ? 'Kurum adı' : 'Çalışma alanınızın adı'}
        <input
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!touched) setSlug(slugify(e.target.value));
          }}
        />
      </label>
      <label>
        Kısa adres
        <input
          required
          pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
          value={slug}
          onChange={(e) => {
            setTouched(true);
            setSlug(e.target.value.toLowerCase());
          }}
        />
        <small className="muted">Davet bağlantılarında görünür. Küçük harf, rakam ve tire.</small>
      </label>
      <button type="submit" disabled={busy}>
        {info.kind === 'clinic' ? 'Kurumu aç' : 'Çalışma alanımı aç'}
      </button>
    </form>
  );
}
