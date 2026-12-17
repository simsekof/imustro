/**
 * Görüntülü görüşme girişi (Supabase Edge Function, Deno) — LiveKit.
 *
 * Görüntü ve ses bu fonksiyondan GEÇMEZ; yalnız kısa ömürlü LiveKit giriş
 * jetonu üretilir. Kayıt yok; SDP, IP ya da içerik loglanmaz.
 *
 * İşlemler (POST gövdesinde `action`):
 *   join   { code }            tek kullanımlık kodu görüşme sırrına çevirir → { secret, token, url, ... }
 *   token  { secret }          aynı görüşme için yeni jeton (yeniden bağlanma)
 *   start  { secret }          uzman danışanı kabul etti (başlangıç saati)
 *   end    { secret }          uzman görüşmeyi bitirdi
 *
 * Yetki ve saat penceresi veritabanında (redeem_call_code, call_event).
 * Anahtarlar yalnız Supabase sırlarında: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
 */
import { createClient } from 'npm:@supabase/supabase-js@^2.120.0';
import { AccessToken } from 'npm:livekit-server-sdk@^2.20.2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

const env = (k: string) => Deno.env.get(k) ?? '';
const LK_URL = env('LIVEKIT_URL');
const LK_KEY = env('LIVEKIT_API_KEY');
const LK_SECRET = env('LIVEKIT_API_SECRET');

function publishableKey(): string {
  const keys = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    const k = parsed.default ?? Object.values(parsed)[0];
    if (k) return k;
  }
  return Deno.env.get('SUPABASE_ANON_KEY') ?? '';
}

interface Grant {
  appointmentId: string;
  identity: string;
  role: 'expert' | 'client';
  name: string;
  closesAt: string;
}

/** Oda = randevu; jeton en geç girişin kapandığı ana kadar geçerli. */
async function lkToken(g: Grant): Promise<string> {
  const ttl = Math.max(60, Math.floor((Date.parse(g.closesAt) - Date.now()) / 1000));
  const at = new AccessToken(LK_KEY, LK_SECRET, {
    identity: g.identity,
    name: g.name,
    ttl,
    metadata: JSON.stringify({ role: g.role }),
  });
  at.addGrant({
    room: `randevu-${g.appointmentId}`,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    // Kayıt/yayın yetkisi yok.
    roomRecord: false,
    roomAdmin: false,
  });
  return await at.toJwt();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST bekleniyor' }, 405);
  if (!LK_URL || !LK_KEY || !LK_SECRET)
    return json({ error: 'Görüntülü görüşme servisi henüz bağlanmadı.' }, 503);

  let body: { action?: string; code?: string; secret?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Geçersiz istek' }, 400);
  }
  // Kullanıcı oturumu gerekmez: kod/sır yetkidir ve veritabanında denetlenir.
  const db = createClient(env('SUPABASE_URL'), publishableKey(), {
    auth: { persistSession: false },
  });

  if (body.action === 'join') {
    const { data, error } = await db.rpc('redeem_call_code', { p_code: body.code ?? '' });
    if (error) return json({ error: error.message }, 403);
    const g = data as Grant & Record<string, unknown>;
    return json({ ...g, url: LK_URL, token: await lkToken(g) });
  }
  const ev = body.action === 'token' ? 'refresh' : body.action;
  if (ev === 'refresh' || ev === 'start' || ev === 'end') {
    const { data, error } = await db.rpc('call_event', {
      p_secret: body.secret ?? '',
      p_event: ev,
    });
    if (error) return json({ error: error.message }, 403);
    if (ev !== 'refresh') return json({ ok: true });
    const g = data as Grant;
    return json({ url: LK_URL, token: await lkToken(g) });
  }
  return json({ error: 'Bilinmeyen işlem' }, 400);
});
