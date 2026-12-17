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

/** Kod adresin `#k=` kısmında gelir (sunuculara gönderilmez); okunur ve adresten silinir. */
export function takeCodeFromHash(loc: Location, hist: History): string | null {
  const m = /[#&]k=([A-Za-z0-9]+)/.exec(loc.hash);
  if (!m) return null;
  hist.replaceState(null, '', loc.pathname + loc.search);
  return m[1] ?? null;
}
