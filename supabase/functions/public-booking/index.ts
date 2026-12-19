/**
 * Randevu sayfası isteği, bot doğrulamasıyla (Supabase Edge Function, Deno).
 * POST { token, args } → Cloudflare Turnstile ile doğrular → public_request_verified.
 *
 * Doğrulama ayarı (booking.public_captcha) açıkken veritabanı tarayıcıdan gelen
 * doğrudan isteği reddeder; istek yalnız buradan geçer. Ziyaretçinin IP'si
 * Cloudflare'e ve veritabanına (yalnız günlük sınır için, özetlenerek) iletilir.
 * Turnstile ücretsizdir; sır yoksa fonksiyon istek almaz.
 */
import { createClient } from 'npm:@supabase/supabase-js@^2.120.0';

const env = (k: string) => Deno.env.get(k) ?? '';

function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    const k = parsed.default ?? Object.values(parsed)[0];
    if (k) return k;
  }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}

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

interface Args {
  p_slug: string;
  p_expert: string;
  p_starts_at: string;
  p_duration: number;
  p_mode: string;
  p_name: string;
  p_phone: string;
  p_note: string;
  p_consent: string | null;
  p_hp: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Yalnız POST' }, 405);
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return json({ error: 'Doğrulama kurulmamış' }, 503);

  let body: { token?: string; args?: Args };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Geçersiz istek' }, 400);
  }
  const ip =
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    '';
  if (!body.token || !body.args) return json({ error: 'Güvenlik doğrulamasını tamamlayın' }, 400);

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', body.token);
  if (ip) form.append('remoteip', ip);
  const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  }).then((r) => r.json() as Promise<{ success: boolean }>);
  if (!check.success)
    return json({ error: 'Güvenlik doğrulaması geçmedi; sayfayı yenileyin' }, 403);

  const db = createClient(env('SUPABASE_URL'), secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const a = body.args;
  const { data, error } = await db.rpc('public_request_verified', {
    p_slug: a.p_slug,
    p_expert: a.p_expert,
    p_starts_at: a.p_starts_at,
    p_duration: a.p_duration,
    p_mode: a.p_mode,
    p_name: a.p_name,
    p_phone: a.p_phone,
    p_note: a.p_note ?? '',
    p_consent: a.p_consent,
    p_hp: a.p_hp ?? '',
    p_ip: ip,
  });
  // Veritabanının Türkçe kural iletileri ziyaretçiye aynen döner (kod ile).
  if (error) return json({ error: error.message, code: error.code }, 400);
  return json(data);
});
