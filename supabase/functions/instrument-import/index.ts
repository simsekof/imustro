/**
 * Word'den ölçek içe aktarma (Supabase Edge Function, Deno).
 *
 * Panel, Word belgesinin METNİNİ tarayıcıda çıkarıp buraya gönderir (dosyanın
 * kendisi sunucuya yüklenmez, depolanmaz). Akış:
 *   1. begin_ai_import (kullanıcının kendi oturumuyla): yetki, aylık hak, metin sınırı.
 *   2. Claude'a metin + çıktı şeması → ham ölçek yapısı (JSON).
 *   3. finish_ai_import: başarı ve jeton sayıları (maliyet takibi).
 * Ham yapı panelde ölçek taslağına çevrilir (packages/shared importToDefinition)
 * ve klinik inceleyip yayınlamadan hiçbir danışana gitmez.
 *
 * Gizlilik: buraya yalnız ölçek belgesi gelir, danışan verisi gelmez.
 * Anthropic API anahtarı yalnız Supabase sırlarındadır (ANTHROPIC_API_KEY).
 *
 * Uzun belgelerde model yanıtı dakikalar sürebilir; Supabase isteği yanıt
 * gelmeden 150 sn beklerse keser. Bu yüzden yanıt hemen başlatılır ve beklerken
 * birkaç saniyede bir boşluk karakteri yollanır (JSON başındaki boşluk geçerlidir).
 */
import Anthropic from 'npm:@anthropic-ai/sdk@^1.20.0';
import { createClient } from 'npm:@supabase/supabase-js@^2.120.0';
import { EXERCISE_PROMPT, EXERCISE_SCHEMA, IMPORT_SCHEMA, SYSTEM_PROMPT } from './schema.ts';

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

const anthropic = new Anthropic(); // ANTHROPIC_API_KEY ortam değişkeninden

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Yalnız POST' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Oturum gerekli' }, 401);

  let workspaceId: string;
  let text: string;
  let kind: 'instrument' | 'exercise';
  try {
    const body = (await req.json()) as { workspaceId?: unknown; text?: unknown; kind?: unknown };
    if (typeof body.workspaceId !== 'string' || typeof body.text !== 'string') throw new Error();
    workspaceId = body.workspaceId;
    text = body.text.trim();
    kind = body.kind === 'exercise' ? 'exercise' : 'instrument';
  } catch {
    return json({ error: 'Geçersiz istek' }, 400);
  }

  // Kullanıcının kendi oturumuyla: RLS ve fonksiyon içi yetki denetimi aynen geçerli.
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', publishableKey(), {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: started, error: startErr } = await db.rpc('begin_ai_import', {
    p_workspace_id: workspaceId,
    p_input_chars: text.length,
    p_kind: kind,
  });
  if (startErr) return json({ error: startErr.message }, 400);
  const { id, model, remaining } = started as { id: string; model: string; remaining: number };

  const finish = (ok: boolean, inTok: number, outTok: number, err: string | null) =>
    db.rpc('finish_ai_import', {
      p_id: id,
      p_ok: ok,
      p_input_tokens: inTok,
      p_output_tokens: outTok,
      p_error: err,
    });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const keepAlive = setInterval(() => controller.enqueue(enc.encode(' ')), 10_000);
      const send = (body: unknown) => {
        clearInterval(keepAlive);
        controller.enqueue(enc.encode(JSON.stringify(body)));
        controller.close();
      };
      let inTok = 0;
      let outTok = 0;
      try {
        // Haiku'da sunucu taraflı yedek model yok; Opus/Sonnet'te ret olursa uygun modele düşer.
        const fallback = model === 'claude-haiku-5-5' ? {} : { fallbacks: 'default' as const };
        const msg = await anthropic.beta.messages
          .stream({
            model,
            max_tokens: 32000,
            betas: ['server-side-fallback-2026-07-01'],
            ...fallback,
            output_config: {
              effort: 'medium',
              format: {
                type: 'json_schema',
                schema: kind === 'exercise' ? EXERCISE_SCHEMA : IMPORT_SCHEMA,
              },
            },
            system: kind === 'exercise' ? EXERCISE_PROMPT : SYSTEM_PROMPT,
            messages: [
              {
                role: 'user',
                content: `Aşağıdaki <belge> etiketleri arasındaki metni dönüştür.\n\n<belge>\n${text}\n</belge>`,
              },
            ],
          })
          .finalMessage();
        inTok = msg.usage.input_tokens ?? 0;
        outTok = msg.usage.output_tokens ?? 0;

        if (msg.stop_reason === 'refusal') throw new Error('Model bu belgeyi işlemeyi reddetti.');
        if (msg.stop_reason === 'max_tokens')
          throw new Error('Belge tek seferde işlenemeyecek kadar uzun; ölçeği bölerek yükleyin.');
        const out = msg.content.find((b: { type: string }) => b.type === 'text') as
          | { text: string }
          | undefined;
        if (!out) throw new Error('Modelden yanıt alınamadı.');
        const raw = JSON.parse(out.text);

        await finish(true, inTok, outTok, null);
        send({ raw, model: msg.model, remaining });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // Hata ayrıntısı (ör. API hatası) kayda kısaltılarak yazılır; belge metni yazılmaz.
        await finish(false, inTok, outTok, message.slice(0, 500));
        send({ error: `İçe aktarma başarısız: ${message}` });
      }
    },
  });

  return new Response(stream, {
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
});
