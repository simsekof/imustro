/**
 * Medya yükleme (Supabase Edge Function, Deno) — Cloudflare R2.
 *
 * Dosya bu fonksiyondan GEÇMEZ: tarayıcı, burada imzalanan kısa ömürlü bir
 * adrese doğrudan R2'ye yükler. Böylece sunucu bant genişliği ve süre maliyeti
 * olmaz; R2'de indirme (egress) ücreti de yoktur.
 *
 * İşlemler (POST gövdesinde `action`):
 *   config  → { enabled, baseUrl }    herkese açık okuma adresinin kökü
 *   begin   → { id, key, uploadUrl }  begin_media_upload (yetki, tür, boyut, kota)
 *   finish  → { ok }                  dosya R2'de mi, boyutu doğru mu; sonra hazır
 *   delete  → { ok }                  delete_media (kullanımdaysa reddeder) + R2'den sil
 *
 * Yetki denetimleri veritabanında, kullanıcının kendi oturumuyla yapılır.
 * R2 anahtarları yalnız Supabase sırlarındadır: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
 * R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL.
 */
import { createClient } from 'npm:@supabase/supabase-js@^2.120.0';
import { AwsClient } from 'npm:aws4fetch@^1.0.20';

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

function publishableKey(): string {
  const keys = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    const k = parsed.default ?? Object.values(parsed)[0];
    if (k) return k;
  }
  return Deno.env.get('SUPABASE_ANON_KEY') ?? '';
}

const env = (k: string) => Deno.env.get(k) ?? '';
const ACCOUNT = env('R2_ACCOUNT_ID');
const BUCKET = env('R2_BUCKET');
const PUBLIC_URL = env('R2_PUBLIC_URL').replace(/\/+$/, '');
const enabled = !!(
  ACCOUNT &&
  BUCKET &&
  PUBLIC_URL &&
  env('R2_ACCESS_KEY_ID') &&
  env('R2_SECRET_ACCESS_KEY')
);

const r2 = enabled
  ? new AwsClient({
      accessKeyId: env('R2_ACCESS_KEY_ID'),
      secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
      service: 's3',
      region: 'auto',
    })
  : null;

const objectUrl = (key: string) =>
  `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;

/** Yükleme adresi 15 dakika geçerlidir. */
async function presignPut(client: AwsClient, key: string, mime: string): Promise<string> {
  const url = new URL(objectUrl(key));
  url.searchParams.set('X-Amz-Expires', '900');
  const signed = await client.sign(
    new Request(url, { method: 'PUT', headers: { 'Content-Type': mime } }),
    { aws: { signQuery: true } },
  );
  return signed.url;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Yalnız POST' }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Geçersiz istek' }, 400);
  }
  const action = body.action;

  if (action === 'config') return json({ enabled, baseUrl: enabled ? PUBLIC_URL : null });
  if (!enabled || !r2) return json({ error: 'Medya depolama henüz bağlanmadı' }, 503);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Oturum gerekli' }, 401);
  const db = createClient(env('SUPABASE_URL'), publishableKey(), {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === 'begin') {
    const { data, error } = await db.rpc('begin_media_upload', {
      p_workspace_id: body.workspaceId,
      p_kind: body.kind,
      p_mime: body.mime,
      p_bytes: body.bytes,
      p_name: typeof body.name === 'string' ? body.name : '',
      p_width: body.width ?? null,
      p_height: body.height ?? null,
      p_duration_sec: body.durationSec ?? null,
    });
    if (error) return json({ error: error.message }, 400);
    const { id, key, mime } = data as { id: string; key: string; mime: string };
    return json({ id, key, uploadUrl: await presignPut(r2, key, mime) });
  }

  if (action === 'finish') {
    const { data: row, error } = await db
      .from('media_assets')
      .select('id, key, bytes, status')
      .eq('id', body.id)
      .single();
    if (error || !row) return json({ error: 'Yükleme bulunamadı' }, 404);
    // Dosya gerçekten yüklendi mi ve bildirilen boyutta mı?
    const head = await r2.fetch(objectUrl(row.key), { method: 'HEAD' });
    const size = Number(head.headers.get('content-length') ?? -1);
    if (!head.ok || size !== Number(row.bytes)) {
      if (head.ok) await r2.fetch(objectUrl(row.key), { method: 'DELETE' });
      await db.rpc('delete_media', { p_id: row.id });
      return json({ error: 'Dosya yüklenemedi ya da boyutu uyuşmuyor; tekrar deneyin' }, 400);
    }
    const { error: e2 } = await db.rpc('finish_media_upload', { p_id: row.id });
    if (e2) return json({ error: e2.message }, 400);
    return json({ ok: true, key: row.key });
  }

  if (action === 'delete') {
    const { data: key, error } = await db.rpc('delete_media', { p_id: body.id });
    if (error) return json({ error: error.message }, 400);
    const res = await r2.fetch(objectUrl(String(key)), { method: 'DELETE' });
    return json({ ok: res.ok || res.status === 404 });
  }

  return json({ error: 'Bilinmeyen işlem' }, 400);
});
