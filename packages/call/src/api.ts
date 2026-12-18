/** `call` Edge Function istemcisi (oturum gerekmez; kod/sır yetkidir). */

export interface JoinInfo {
  secret: string;
  appointmentId: string;
  identity: string;
  role: 'expert' | 'client';
  name: string;
  otherName: string;
  startsAt: string;
  durationMin: number;
  closesAt: string;
  maxQuality: '360p' | '540p' | '720p';
  started: boolean;
  /** Bilgisayar koduyla girildi (dönüş düğmesi gösterilmez). */
  desktop?: boolean;
  url: string;
  token: string;
}

export class CallApi {
  constructor(private readonly fnUrl: string) {}

  private async post<T>(body: Record<string, string>): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.fnUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.');
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? 'Görüşmeye bağlanılamadı.');
    return data;
  }

  join(code: string) {
    return this.post<JoinInfo>({ action: 'join', code });
  }
  token(secret: string) {
    return this.post<{ url: string; token: string }>({ action: 'token', secret });
  }
  start(secret: string) {
    return this.post<{ ok: true }>({ action: 'start', secret });
  }
  end(secret: string) {
    return this.post<{ ok: true }>({ action: 'end', secret });
  }
}

/** "12.40" gibi geçen süre (dakika.saniye). */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}.${String(s % 60).padStart(2, '0')}`;
}

/** Bitişe kalan dakika (yukarı yuvarlanır, eksiye düşmez). */
export function minutesLeft(startsAt: string, durationMin: number, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(startsAt) + durationMin * 60_000 - now) / 60_000));
}

/**
 * Kod ve uygulamaya dönüş adresi adresin `#` kısmında gelir (sunuculara gönderilmez);
 * okunur ve adresten silinir. Dönüş yalnız uygulamanın kendi şemalarına izinlidir.
 */
export function takeCodeFromHash(
  loc: Location,
  hist: History,
): { code: string | null; back: string | null } {
  const params = new URLSearchParams(loc.hash.replace(/^#/, ''));
  const code = params.get('k');
  const back = params.get('r');
  if (code || back) hist.replaceState(null, '', loc.pathname + loc.search);
  return {
    code: code && /^[A-Za-z0-9-]+$/.test(code) ? code : null,
    back: back && safeBack(back) ? back : null,
  };
}

/** Yalnız uygulama şemaları (yüklü uygulama: imustro://, Expo Go: exp://). */
export function safeBack(url: string): boolean {
  return /^(imustro|exps?):\/\/[^\s"'<>]*$/.test(url);
}

/** "K7M2QX9P" → "K7M2-QX9P" */
export function fmtShortCode(code: string): string {
  const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

/** LiveKit'in İngilizce bağlantı hatasını kısa, ne yapılacağını söyleyen Türkçeye çevirir. Teknik ayrıntı yalnız konsola (jeton/kod gizlenir). */
export function connectError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  console.warn('Görüşme bağlantı hatası:', msg.replace(/[A-Za-z0-9_-]{20,}/g, '…'));
  if (/invalid token|unauthori[sz]ed|401|403|permission/i.test(msg))
    return 'Görüşme servisine şu an bağlanılamıyor. Lütfen uzmanına ya da kliniğine haber ver.';
  if (/timeout|timed out|network|failed to fetch|websocket|signal connection|offline/i.test(msg))
    return 'Bağlantı kurulamadı. İnternet bağlantını kontrol edip yeniden dene.';
  return 'Görüşmeye bağlanılamadı. Birazdan yeniden dene.';
}
