/**
 * Takvim aboneliği (Supabase Edge Function, Deno): GET /calendar?t=<anahtar>
 *
 * Google Takvim / Outlook / Apple Takvim bu adresi birkaç saatte bir çeker.
 * Yalnız uzmanın kendi randevularının saati ve türü döner; danışan adı yazılmaz
 * ("Görüşme"). Anahtar veritabanında yalnız özet olarak saklanır (calendar_feed).
 * Yanıt 15 dakika önbelleklenir: tekrar eden çekmeler veritabanına gitmez.
 */
import { createClient } from 'npm:@supabase/supabase-js@^2.120.0';

const env = (k: string) => Deno.env.get(k) ?? '';

function publishableKey(): string {
  const keys = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    const k = parsed.default ?? Object.values(parsed)[0];
    if (k) return k;
  }
  return Deno.env.get('SUPABASE_ANON_KEY') ?? '';
}

interface Feed {
  name: string | null;
  events: {
    id: string;
    starts_at: string;
    minutes: number;
    mode: string;
    room: string | null;
    updated_at: string;
  }[];
  off: { id: string; starts_at: string; ends_at: string }[];
}

/** 20261219T093000Z */
function stamp(iso: string | Date): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/** RFC 5545 metin kaçışı. */
function esc(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** 75 sekizliden uzun satırlar katlanır (yaklaşık: karakter sayısı). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

function ics(feed: Feed): string {
  const now = stamp(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Imustro//Takvim//TR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(feed.name ? `${feed.name} randevuları` : 'Randevular')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of feed.events) {
    const end = new Date(Date.parse(e.starts_at) + e.minutes * 60_000);
    const where =
      e.mode === 'in_person' ? (e.room ? `Yüz yüze · ${e.room}` : 'Yüz yüze') : 'Online';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@imustro`,
      `DTSTAMP:${now}`,
      `LAST-MODIFIED:${stamp(e.updated_at)}`,
      `DTSTART:${stamp(e.starts_at)}`,
      `DTEND:${stamp(end)}`,
      'SUMMARY:Görüşme',
      `LOCATION:${esc(where)}`,
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  for (const o of feed.off) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:off-${o.id}@imustro`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(o.starts_at)}`,
      `DTEND:${stamp(o.ends_at)}`,
      'SUMMARY:İzin',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Yalnız GET', { status: 405 });
  }
  const token = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[0-9a-f]{64}$/.test(token)) return new Response('Bulunamadı', { status: 404 });

  const db = createClient(env('SUPABASE_URL'), publishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc('calendar_feed', { p_token: token });
  if (error) return new Response('Geçici hata', { status: 503 });
  if (!data) return new Response('Bulunamadı', { status: 404 });

  return new Response(req.method === 'HEAD' ? null : ics(data as Feed), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="randevular.ics"',
      'Cache-Control': 'private, max-age=900',
    },
  });
});
