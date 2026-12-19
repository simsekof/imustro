-- Uygulama kapalıyken bildirim (Expo push; servis ücretsiz).
--
-- Akış: olay (randevu, istek, mesaj, yeni hafta, görüşme hatırlatması) → push_outbox
-- → her dakika pg_cron: internal.push_tick() → pg_net ile Expo'ya toplu gönderim.
-- Ayrı sunucu, fonksiyon ya da gizli anahtar gerekmez. pg_cron / pg_net olmayan
-- ortamda (yerel test) kuyruk dolar ama gönderim atlanır.
--
-- Gizlilik: kilit ekranında danışan adı ve sağlık bilgisi yok; metinler tarafsız.
-- Kişi türleri tek tek kapatabilir (push_mutes). Sessiz saatlerde (kliniğin
-- notifications.quiet_start/end ayarı) bildirim sabaha ertelenir; kişinin kendi
-- seçtiği görüşme hatırlatması ertelenmez.

-- ---------------------------------------------------------------------
-- 1) Cihazlar ve tercihler
-- ---------------------------------------------------------------------
create table public.push_tokens (
  token      text primary key check (token ~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{10,200}\]$'),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  platform   text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
create policy own_read on public.push_tokens for select to authenticated using (user_id = (select auth.uid()));
grant select on public.push_tokens to authenticated;
grant all on public.push_tokens to service_role;

-- Kapatılan bildirim türleri (satır yoksa açık).
create table public.push_mutes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind    text not null check (kind in ('appointment', 'message', 'reminder', 'program')),
  primary key (user_id, kind)
);
alter table public.push_mutes enable row level security;
create policy own_read on public.push_mutes for select to authenticated using (user_id = (select auth.uid()));
grant select on public.push_mutes to authenticated;
grant all on public.push_mutes to service_role;

create table public.push_outbox (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  kind         text not null,
  title        text not null check (char_length(title) <= 80),
  body         text not null check (char_length(body) <= 200),
  url          text check (char_length(url) <= 200),
  dedupe       text unique,
  send_after   timestamptz not null default now(),
  sent_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index push_outbox_due_idx on public.push_outbox (send_after) where sent_at is null;
alter table public.push_outbox enable row level security; -- yalnız sunucu
grant all on public.push_outbox to service_role;

-- Gönderilen istekler: yanıtta "cihaz artık kayıtlı değil" gelen adresler silinir.
create table public.push_requests (
  request_id bigint primary key,
  tokens     text[] not null,
  created_at timestamptz not null default now()
);
alter table public.push_requests enable row level security;
grant all on public.push_requests to service_role;

create function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Oturum gerekli' using errcode = 'insufficient_privilege';
  end if;
  -- Aynı telefonda başka hesap açılırsa cihaz yeni kişiye geçer.
  insert into public.push_tokens (token, user_id, platform) values (p_token, auth.uid(), p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

create function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token and user_id = (select auth.uid());
$$;

create function public.set_push_mute(p_kind text, p_muted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Oturum gerekli' using errcode = 'insufficient_privilege';
  end if;
  if p_muted then
    insert into public.push_mutes (user_id, kind) values (auth.uid(), p_kind) on conflict do nothing;
  else
    delete from public.push_mutes where user_id = auth.uid() and kind = p_kind;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2) Kuyruğa yazma
-- ---------------------------------------------------------------------
create function internal.push_tz() returns text language sql immutable as $$ select 'Europe/Istanbul' $$;

-- "21.12 14:00" (kilit ekranında ad ya da konu yok, yalnız zaman).
create function internal.push_when(p timestamptz) returns text
language sql stable set search_path = '' as $$
  select to_char(p at time zone internal.push_tz(), 'DD.MM HH24:MI');
$$;

-- Sessiz saatteyse sessiz saatin bittiği ana kaydırır.
create function internal.after_quiet(p_ws uuid, p_at timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  qs time := (internal.ws_setting(p_ws, 'notifications.quiet_start', '"22:00"') #>> '{}')::time;
  qe time := (internal.ws_setting(p_ws, 'notifications.quiet_end', '"08:00"') #>> '{}')::time;
  l timestamp := p_at at time zone internal.push_tz();
begin
  if qs = qe then return p_at; end if;
  if qs > qe then -- gece boyunca (ör. 22–08)
    if l::time >= qs then return ((l::date + 1) + qe) at time zone internal.push_tz(); end if;
    if l::time < qe then return (l::date + qe) at time zone internal.push_tz(); end if;
  elsif l::time >= qs and l::time < qe then
    return (l::date + qe) at time zone internal.push_tz();
  end if;
  return p_at;
end $$;

create function internal.enqueue_push(p_user uuid, p_ws uuid, p_kind text, p_title text, p_body text,
                                      p_url text default null, p_dedupe text default null,
                                      p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Cihazı olmayan (ör. uygulamaya katılmamış) ya da bu türü kapatan kişiye kayıt bile açılmaz.
  if p_user is null or not exists (select 1 from public.push_tokens t where t.user_id = p_user)
     or exists (select 1 from public.push_mutes m where m.user_id = p_user and m.kind = p_kind) then
    return;
  end if;
  insert into public.push_outbox (user_id, workspace_id, kind, title, body, url, dedupe, send_after)
  values (p_user, p_ws, p_kind, left(p_title, 80), left(p_body, 200), p_url, p_dedupe,
          case when p_kind = 'reminder' then p_at else internal.after_quiet(p_ws, p_at) end)
  on conflict (dedupe) do nothing;
end $$;

-- Randevu verildi / ertelendi / iptal: karşı tarafa (işlemi yapan kişiye değil).
create function internal.push_on_appt_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_body text;
  u uuid;
begin
  if new.kind not in ('created', 'rescheduled', 'cancelled') then return new; end if;
  select * into a from public.appointments where id = new.appointment_id;
  if a.id is null then return new; end if;
  v_body := case new.kind
    when 'created' then 'Yeni randevu: ' || internal.push_when(coalesce(new.new_starts_at, a.starts_at))
    when 'rescheduled' then 'Randevu saati değişti: ' || internal.push_when(coalesce(new.new_starts_at, a.starts_at))
    else 'Randevu iptal edildi: ' || internal.push_when(coalesce(new.old_starts_at, a.starts_at)) end;
  foreach u in array array[a.client_id, a.expert_id] loop
    if u is distinct from new.actor_id then
      perform internal.enqueue_push(u, a.workspace_id, 'appointment', 'Randevu', v_body, '/randevu');
    end if;
  end loop;
  return new;
end $$;
create trigger push_appt_event after insert on public.appointment_events
  for each row execute function internal.push_on_appt_event();

-- Randevu isteği: danışan isteyince uzmana, uzman saat önerince danışana; ret danışana.
create function internal.push_on_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    -- Başka saat önerisi aynı işlemde eski isteği reddeder: "yanıtlandı" bildirimi gitmez.
    if new.replaces_id is not null then
      delete from public.push_outbox where dedupe = 'decl:' || new.replaces_id::text and sent_at is null;
    end if;
    if new.requested_by = 'client' then
      perform internal.enqueue_push(new.expert_id, new.workspace_id, 'appointment', 'Randevu',
        'Yeni randevu isteği: ' || internal.push_when(new.starts_at), '/randevu');
    else
      perform internal.enqueue_push(new.client_id, new.workspace_id, 'appointment', 'Randevu',
        'Uzmanın yeni bir saat önerdi: ' || internal.push_when(new.starts_at), '/randevu');
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'declined'
        and new.requested_by = 'client' then
    perform internal.enqueue_push(new.client_id, new.workspace_id, 'appointment', 'Randevu',
      'Randevu isteğin yanıtlandı', '/randevu', 'decl:' || new.id::text);
  end if;
  return new;
end $$;
create trigger push_request after insert or update of status on public.appointment_requests
  for each row execute function internal.push_on_request();

create function internal.push_on_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform internal.enqueue_push(case when new.sender_id = new.client_id then new.expert_id else new.client_id end,
                                new.workspace_id, 'message', 'Mesaj', 'Yeni bir mesajın var', '/mesajlar');
  return new;
end $$;
create trigger push_message after insert on public.messages
  for each row execute function internal.push_on_message();

-- Programda yeni hafta açılınca danışana (bir kez).
create function internal.push_on_week_open() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  e public.enrollments;
begin
  if new.state::text <> 'open' or (tg_op = 'UPDATE' and old.state::text = 'open') then return new; end if;
  select * into e from public.enrollments where id = new.enrollment_id;
  if e.id is not null then
    perform internal.enqueue_push(e.client_id, e.workspace_id, 'program', 'Program',
      'Yeni haftan açıldı', '/program', 'week:' || new.id::text);
  end if;
  return new;
end $$;
create trigger push_week_open after insert or update of state on public.enrollment_weeks
  for each row execute function internal.push_on_week_open();

-- Görüşme hatırlatmaları (uzmanın ayarındaki dakikalar): zamanı gelenleri kuyruğa yazar.
-- Her dakika çalışır; aynı hatırlatma bir kez yazılır (dedupe). Ertelenen randevunun
-- yeni saatine göre yeniden hesaplanır (anahtarda saat var).
create function internal.enqueue_session_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select a.id, a.workspace_id, a.client_id, a.expert_id, a.starts_at, (o.v)::integer as mins
    from public.appointments a,
         jsonb_array_elements_text(internal.ws_setting(a.workspace_id, 'sessions.reminder_offsets_minutes',
                                                       '[1440, 15]', a.expert_id)) o(v)
    where a.status = 'scheduled' and a.starts_at > now() and a.starts_at < now() + interval '8 days'
      and a.starts_at - make_interval(mins => (o.v)::integer) between now() - interval '10 minutes' and now()
  loop
    perform internal.enqueue_push(u, r.workspace_id, 'reminder', 'Görüşme',
      'Yaklaşan görüşme: ' || internal.push_when(r.starts_at), '/randevu',
      'rem:' || r.id || ':' || extract(epoch from r.starts_at)::bigint || ':' || r.mins || ':' || u)
    from unnest(array[r.client_id, r.expert_id]) u;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 3) Gönderim (pg_net varsa)
-- ---------------------------------------------------------------------
create function internal.push_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_net boolean := to_regproc('net.http_post') is not null;
  v_msgs jsonb;
  v_tokens text[];
  v_req bigint;
  v_sent integer := 0;
  r record;
begin
  perform internal.enqueue_session_reminders();
  -- Eski kayıtlar: gönderilen 7 gün, gönderilemeyen 2 gün sonra silinir (depolama küçük kalır).
  delete from public.push_outbox
  where (sent_at is not null and sent_at < now() - interval '7 days')
     or (sent_at is null and send_after < now() - interval '2 days');
  if not v_net then return 0; end if;

  -- Önceki gönderimlerin yanıtları: kayıtlı olmayan cihazlar silinir.
  for r in select q.request_id, q.tokens from public.push_requests q where q.created_at < now() - interval '30 seconds'
  loop
    execute $q$
      delete from public.push_tokens t
      using (select (x.e ->> 'status') st, x.e #>> '{details,error}' er, x.i
             from net._http_response h,
                  jsonb_array_elements(case when jsonb_typeof(h.content::jsonb -> 'data') = 'array'
                                            then h.content::jsonb -> 'data' else '[]' end)
                    with ordinality x(e, i)
             where h.id = $1) d
      where d.st = 'error' and d.er = 'DeviceNotRegistered' and t.token = ($2)[d.i]
    $q$ using r.request_id, r.tokens;
    delete from public.push_requests where request_id = r.request_id;
  end loop;

  -- Zamanı gelenler, cihaz başına bir ileti; Expo'ya 100'erli paketlerle.
  for r in
    with due as (
      select o.id from public.push_outbox o
      where o.sent_at is null and o.send_after <= now()
      order by o.send_after limit 500 for update skip locked
    ), marked as (
      update public.push_outbox o set sent_at = now() from due where o.id = due.id
      returning o.*
    ), msgs as (
      select t.token, jsonb_build_object('to', t.token, 'title', m.title, 'body', m.body, 'sound', 'default',
               'channelId', 'bildirimler', 'data', jsonb_build_object('url', m.url, 'ws', m.workspace_id)) msg,
             row_number() over (order by m.id, t.token) rn
      from marked m join public.push_tokens t on t.user_id = m.user_id
    )
    select array_agg(token order by rn) tokens, jsonb_agg(msg order by rn) msgs
    from msgs group by (rn - 1) / 100
  loop
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      into v_req
      using 'https://exp.host/--/api/v2/push/send', r.msgs,
            '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb;
    insert into public.push_requests (request_id, tokens) values (v_req, r.tokens);
    v_sent := v_sent + cardinality(r.tokens);
  end loop;
  return v_sent;
end $$;

revoke all on function public.register_push_token(text, text), public.unregister_push_token(text),
  public.set_push_mute(text, boolean) from public, anon;
grant execute on function public.register_push_token(text, text), public.unregister_push_token(text),
  public.set_push_mute(text, boolean) to authenticated, service_role;
revoke all on function internal.enqueue_push(uuid, uuid, text, text, text, text, text, timestamptz),
  internal.push_tick(), internal.enqueue_session_reminders(), internal.push_on_appt_event(),
  internal.push_on_request(), internal.push_on_message(), internal.push_on_week_open() from public;

-- ---------------------------------------------------------------------
-- 4) Zamanlayıcı (Supabase'te pg_cron + pg_net hazır; yoksa atlanır)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    perform cron.schedule('imustro-push', '* * * * *', 'select internal.push_tick()');
  end if;
end $$;
