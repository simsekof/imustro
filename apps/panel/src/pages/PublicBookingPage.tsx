import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { embedAllowed } from '../lib/publicBooking';
import { supabase } from '../lib/supabase';

/**
 * Herkese açık randevu sayfası: /r/<klinik>[/<uzman>][?embed=1]
 *
 * Giriş gerektirmez. Ziyaretçi uzman, görüşme türü, süre ve boş saat seçer; adını ve
 * telefonunu yazıp İSTEK gönderir (onaylanınca klinik arar ya da WhatsApp ile davet eder).
 * Boş saatler sunucudaki kurallarla gelir (public_slots). Gömüldüğünde yalnız kliniğin
 * izin verdiği sitelerde açılır ve yüksekliğini üst sayfaya bildirir (embed.js).
 */

interface Expert {
  id: string;
  name: string;
  title: string | null;
  bio: string;
  durations: number[];
  kinds: ('both' | 'online' | 'in_person')[];
}

interface Info {
  name: string;
  primary: string;
  accent: string;
  days: number;
  min_hours: number;
  embed_sites: string;
  rooms: boolean;
  kvkk: { id: string; title: string; body: string } | null;
  experts: Expert[];
}

type Mode = 'online' | 'in_person';

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayKey = (iso: string) => ymd(new Date(iso));
const fmtDay = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

const TURNSTILE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '';
const FN_BASE = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1`;
const ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

interface TurnstileApi {
  render(
    el: HTMLElement,
    o: {
      sitekey: string;
      language: string;
      callback: (t: string) => void;
      'expired-callback': () => void;
    },
  ): string;
  reset(id?: string): void;
}
const turnstile = () => (window as Window & { turnstile?: TurnstileApi }).turnstile;

/** Cloudflare Turnstile betiği yalnız form açılınca, bir kez yüklenir. */
let turnstileLoad: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  turnstileLoad ??= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    sc.async = true;
    sc.onload = () => resolve();
    sc.onerror = () => reject(new Error('Doğrulama yüklenemedi'));
    document.head.appendChild(sc);
  });
  return turnstileLoad;
}

/** Gömülü açıldıysa üst sayfanın alan adı (bilinmiyorsa boş). */
function parentHost(): string | null {
  if (window.self === window.top) return null;
  const anc = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
  const origin = anc?.length ? anc[0] : document.referrer;
  try {
    return origin ? new URL(origin).hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

export function PublicBookingPage() {
  const [, , slug = '', fixedExpert = ''] = window.location.pathname.split('/');
  const embed = new URLSearchParams(window.location.search).has('embed');
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [expertId, setExpertId] = useState(fixedExpert);
  const [mode, setMode] = useState<Mode>('online');
  const [duration, setDuration] = useState<number | null>(null);
  const [from, setFrom] = useState(() => new Date());
  const [slots, setSlots] = useState<string[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [hp, setHp] = useState('');
  const [consent, setConsent] = useState(false);
  const [showKvkk, setShowKvkk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const widget = useRef<string | null>(null);
  // Doğrulama kutusu form göründüğünde yerleşir.
  const captchaBox = useCallback((el: HTMLDivElement | null) => {
    if (!el || !TURNSTILE_KEY) return;
    void loadTurnstile()
      .then(() => {
        const api = turnstile();
        if (!api || el.childElementCount) return;
        widget.current = api.render(el, {
          sitekey: TURNSTILE_KEY,
          language: 'tr',
          callback: (t) => setCaptcha(t),
          'expired-callback': () => setCaptcha(null),
        });
      })
      .catch((err: Error) => setError(err.message));
  }, []);
  const resetCaptcha = () => {
    if (widget.current) turnstile()?.reset(widget.current);
  };

  useEffect(() => {
    void supabase.rpc('public_booking_info', { p_slug: slug }).then(({ data }) => {
      const i = (data as Info | null) ?? null;
      setInfo(i);
      if (i && !fixedExpert && i.experts.length === 1) setExpertId(i.experts[0]?.id ?? '');
    });
  }, [slug, fixedExpert]);

  const expert = info?.experts.find((e) => e.id === expertId) ?? null;
  const modes = useMemo<Mode[]>(() => {
    if (!expert) return [];
    const k = new Set(expert.kinds);
    const out: Mode[] = [];
    if (k.has('both') || k.has('online')) out.push('online');
    if (k.has('both') || k.has('in_person')) out.push('in_person');
    return out;
  }, [expert]);

  useEffect(() => {
    if (!expert) return;
    setDuration((d) =>
      d && expert.durations.includes(d)
        ? d
        : (expert.durations[expert.durations.length - 1] ?? null),
    );
    setMode((m) => (modes.includes(m) ? m : (modes[0] ?? 'online')));
  }, [expert, modes]);

  // Bir haftalık boş saat (sayfa ileri-geri); yoklama yok, seçim değişince tek istek.
  useEffect(() => {
    setSlots(null);
    setPicked(null);
    if (!expertId || !duration) return;
    void supabase
      .rpc('public_slots', {
        p_slug: slug,
        p_expert: expertId,
        p_duration: duration,
        p_mode: mode,
        p_from: ymd(from),
        p_days: 7,
      })
      .then(({ data }) => {
        const s = (data ?? []) as string[];
        setSlots(s);
        setDay(s.length ? dayKey(s[0] ?? '') : null);
      });
  }, [slug, expertId, duration, mode, from]);

  // Gömülüyken yüksekliği üst sayfaya bildir (iframe kendini uzatır).
  useEffect(() => {
    if (!embed) return;
    const post = () =>
      window.parent.postMessage({ imustro: 'height', h: document.body.scrollHeight }, '*');
    post();
    const ro = new ResizeObserver(post);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, [embed]);

  if (info === undefined) return <main className="pub center muted">Yükleniyor…</main>;
  if (info === null)
    return (
      <main className="pub center stack">
        <p>Bu randevu sayfası şu an kapalı. Lütfen kliniği arayın.</p>
      </main>
    );
  if (!embedAllowed(info.embed_sites, parentHost()))
    return (
      <main className="pub center stack">
        <p>Bu randevu sayfası yalnız kliniğin kendi sitesinde gösterilebilir.</p>
        <a href={window.location.pathname} target="_blank" rel="noreferrer">
          Sayfayı ayrı pencerede aç
        </a>
      </main>
    );

  const days = [...new Set((slots ?? []).map(dayKey))];
  const daySlots = (slots ?? []).filter((s) => dayKey(s) === day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const limit = new Date(today.getTime() + info.days * 86_400_000);

  async function send() {
    if (!picked || !duration || !info) return;
    setBusy(true);
    setError(null);
    const args = {
      p_slug: slug,
      p_expert: expertId,
      p_starts_at: picked,
      p_duration: duration,
      p_mode: mode,
      p_name: name,
      p_phone: phone,
      p_note: note,
      p_consent: info.kvkk?.id ?? null,
      p_hp: hp,
    };
    // Doğrulama kuruluysa istek doğrulayan sunucu fonksiyonundan geçer.
    let e: { message: string; code?: string | undefined } | null = null;
    if (TURNSTILE_KEY) {
      if (!captcha) {
        setBusy(false);
        return setError('Lütfen güvenlik doğrulamasını tamamlayın');
      }
      const res = await fetch(`${FN_BASE}/public-booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: ANON_KEY },
        body: JSON.stringify({ token: captcha, args }),
      }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as {
        error?: string;
        code?: string;
      } | null;
      if (!res?.ok)
        e = { message: body?.error ?? 'Gönderilemedi; tekrar deneyin', code: body?.code };
      setCaptcha(null);
      resetCaptcha();
    } else {
      e = (await supabase.rpc('public_request', args)).error;
    }
    setBusy(false);
    if (e) {
      setError(e.message);
      if (e.code === '23P01') setFrom(new Date(from)); // saat doldu: listeyi tazele
      return;
    }
    setSent(true);
  }

  const style = { '--brand': info.primary, '--accent': info.accent } as CSSProperties;
  return (
    <main className={`pub${embed ? ' embed' : ''}`} style={style}>
      <header className="pub-head">
        <h1>{info.name}</h1>
        <p className="muted">Randevu isteği gönderin; klinik onaylayınca size dönülür.</p>
      </header>

      {sent ? (
        <section className="pub-card stack">
          <h2>İsteğiniz alındı</h2>
          <p>
            {fmtDay(dayKey(picked ?? ''))} {fmtTime(picked ?? '')} için isteğiniz kliniğe iletildi.
            Onaylanınca telefonla ya da WhatsApp üzerinden size dönülecek.
          </p>
        </section>
      ) : (
        <>
          {!fixedExpert && info.experts.length > 1 && (
            <section className="pub-card stack">
              <h2>Uzman</h2>
              <div className="pub-experts">
                {info.experts.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className={`pub-expert${e.id === expertId ? ' on' : ''}`}
                    aria-pressed={e.id === expertId}
                    onClick={() => setExpertId(e.id)}
                  >
                    <b>{e.name}</b>
                    {e.title && <span className="muted">{e.title}</span>}
                    {e.bio && <small>{e.bio}</small>}
                  </button>
                ))}
              </div>
            </section>
          )}
          {info.experts.length === 0 && (
            <section className="pub-card">
              <p>Şu an çevrim içi randevu verilebilen uzman yok. Lütfen kliniği arayın.</p>
            </section>
          )}
          {expert && (
            <section className="pub-card stack">
              {fixedExpert && (
                <div className="stack tight">
                  <b>{expert.name}</b>
                  {expert.title && <span className="muted">{expert.title}</span>}
                </div>
              )}
              <div className="row">
                {modes.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={m === mode ? '' : 'secondary'}
                    aria-pressed={m === mode}
                    onClick={() => setMode(m)}
                  >
                    {m === 'online' ? 'Çevrim içi' : 'Yüz yüze'}
                  </button>
                ))}
                {expert.durations.length > 1 &&
                  expert.durations.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={d === duration ? '' : 'secondary'}
                      aria-pressed={d === duration}
                      onClick={() => setDuration(d)}
                    >
                      {d} dk
                    </button>
                  ))}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="link"
                  disabled={from <= today}
                  onClick={() => {
                    const d = new Date(from.getTime() - 7 * 86_400_000);
                    setFrom(d < today ? today : d);
                  }}
                >
                  ‹ Önceki hafta
                </button>
                <span className="grow" />
                <button
                  type="button"
                  className="link"
                  disabled={from.getTime() + 7 * 86_400_000 > limit.getTime()}
                  onClick={() => setFrom(new Date(from.getTime() + 7 * 86_400_000))}
                >
                  Sonraki hafta ›
                </button>
              </div>
              {slots === null && <p className="muted">Boş saatler yükleniyor…</p>}
              {slots?.length === 0 && <p className="muted">Bu hafta boş saat yok.</p>}
              {days.length > 0 && (
                <div className="row">
                  {days.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={d === day ? '' : 'secondary'}
                      onClick={() => setDay(d)}
                    >
                      {new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                      })}
                    </button>
                  ))}
                </div>
              )}
              {daySlots.length > 0 && (
                <div className="pub-times">
                  {daySlots.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={s === picked ? '' : 'secondary'}
                      aria-pressed={s === picked}
                      onClick={() => setPicked(s)}
                    >
                      {fmtTime(s)}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
          {picked && (
            <section className="pub-card stack">
              <h2>
                {fmtDay(dayKey(picked))} {fmtTime(picked)}
              </h2>
              <label>
                Ad soyad
                <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Telefon
                <input
                  value={phone}
                  inputMode="tel"
                  maxLength={24}
                  placeholder="0555 123 45 67"
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              <label>
                Not (isteğe bağlı)
                <textarea
                  value={note}
                  maxLength={300}
                  rows={2}
                  onChange={(e) => setNote(e.target.value)}
                />
                <small className="muted">
                  Lütfen buraya sağlık bilgisi yazmayın; görüşmede konuşursunuz.
                </small>
              </label>
              {/* Botlar için görünmez alan: insanlar görmez, doldurulursa istek yok sayılır. */}
              <input
                className="pub-hp"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={hp}
                onChange={(e) => setHp(e.target.value)}
              />
              {info.kvkk && (
                <div className="stack tight">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    <span>
                      <button type="button" className="link" onClick={() => setShowKvkk(!showKvkk)}>
                        {info.kvkk.title}
                      </button>
                      ’ni okudum.
                    </span>
                  </label>
                  {showKvkk && <div className="pub-kvkk">{info.kvkk.body}</div>}
                </div>
              )}
              {TURNSTILE_KEY && <div ref={captchaBox} />}
              {error && <p className="error">{error}</p>}
              <button
                type="button"
                disabled={
                  busy ||
                  (!!TURNSTILE_KEY && !captcha) ||
                  name.trim().length < 2 ||
                  phone.replace(/\D/g, '').length < 10 ||
                  (!!info.kvkk && !consent)
                }
                onClick={() => void send()}
              >
                İstek gönder
              </button>
            </section>
          )}
        </>
      )}
      <p className="pub-foot muted">
        Acil bir durumda 112'yi arayın. Bu sayfa acil yardım için değildir.
      </p>
    </main>
  );
}
