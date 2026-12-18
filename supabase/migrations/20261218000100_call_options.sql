-- Görüşme seçenekleri:
--  A) Danışan bilgisayardan katılır: uygulamada kısa kod (ör. K7M2-QX9P) görünür,
--     görüşme sayfasına yazılır. Tek kullanımlık, kısa ömürlü (ayar), yeni kod eskisini siler.
--     Hatalı denemeler sayılır; çok denemede sayfa bir süre kod kabul etmez.
--  B) Uzman kendi Zoom/Meet/Teams bağlantısını kullanabilir (varsayılan Imustro).
--     Randevuya özel bağlantı > uzmanın varsayılanı. Bağlantı danışana yalnız saat
--     penceresinde sunucudan verilir; tablolar istemciye kapalıdır.

alter table internal.call_codes add column desktop boolean not null default false;

-- Uzmanın görüşme yöntemi ve varsayılan dış bağlantısı (istemci doğrudan okuyamaz).
create table internal.expert_call_links (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  expert_id    uuid not null references public.profiles (id) on delete cascade,
  provider     text not null default 'imustro' check (provider in ('imustro', 'external')),
  url          text check (url is null or char_length(url) <= 500),
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, expert_id)
);

-- Randevuya özel dış bağlantı (randevu tablosunda değil: danışan randevusunu her an okuyabilir).
create table internal.appointment_links (
  appointment_id uuid primary key references public.appointments (id) on delete cascade,
  url            text not null check (char_length(url) <= 500)
);

-- Kaba kuvvete karşı: hatalı kod denemeleri (yalnız zaman; kod ya da IP saklanmaz).
create table internal.call_code_failures (at timestamptz not null default now());
create index call_code_failures_at_idx on internal.call_code_failures (at);

-- Bağlantı izinli mi? Yalnız https; alan adı ayardaki listede ya da onun alt alanı
-- (zoom.us.kotu.com gibi sondan benzetmeler reddedilir).
create function internal.external_link_ok(p_ws uuid, p_expert uuid, p_url text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_host text := lower(substring(coalesce(p_url, '') from '^https://([^/:?#@]+)(?::443)?(?:[/?#]|$)'));
  v_list text := trim(both '"' from (internal.ws_setting(p_ws, 'sessions.video_external_domains',
    '"zoom.us, zoom.com, meet.google.com, teams.microsoft.com, teams.live.com"', p_expert))::text);
  d text;
begin
  if v_host is null or char_length(p_url) > 500 or p_url ~ '\s' then return false; end if;
  if not (internal.ws_setting(p_ws, 'sessions.video_external_allowed', 'true', p_expert))::text::boolean then
    return false;
  end if;
  foreach d in array string_to_array(v_list, ',') loop
    d := lower(trim(d));
    if d <> '' and (v_host = d or v_host like '%.' || d) then return true; end if;
  end loop;
  return false;
end $$;

-- Randevunun geçerli dış bağlantısı (yoksa null = Imustro görüşmesi).
create function internal.call_link(a public.appointments) returns text
language sql stable security definer set search_path = '' as $$
  select case when internal.external_link_ok(a.workspace_id, a.expert_id, u.url) then u.url end
  from (
    select coalesce(
      (select l.url from internal.appointment_links l where l.appointment_id = a.id),
      (select e.url from internal.expert_call_links e
        where e.workspace_id = a.workspace_id and e.expert_id = a.expert_id and e.provider = 'external')
    ) as url
  ) u;
$$;

-- Uzman: kendi yöntemi ve bağlantısı.
create function public.my_call_link(p_workspace_id uuid)
returns table (provider text, url text, allowed boolean, domains text)
language sql stable security definer set search_path = '' as $$
  select coalesce(e.provider, 'imustro'), e.url,
    (internal.ws_setting(p_workspace_id, 'sessions.video_external_allowed', 'true', (select auth.uid())))::text::boolean,
    trim(both '"' from (internal.ws_setting(p_workspace_id, 'sessions.video_external_domains',
      '"zoom.us, zoom.com, meet.google.com, teams.microsoft.com, teams.live.com"', (select auth.uid())))::text)
  from (select 1) x
  left join internal.expert_call_links e
    on e.workspace_id = p_workspace_id and e.expert_id = (select auth.uid())
  where internal.has_ws_role(p_workspace_id, internal.staff_roles());
$$;

create function public.set_my_call_link(p_workspace_id uuid, p_provider text, p_url text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text := nullif(trim(coalesce(p_url, '')), '');
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Bu ayarı yalnız uzman değiştirebilir' using errcode = 'insufficient_privilege';
  end if;
  if p_provider not in ('imustro', 'external') then raise exception 'Geçersiz görüşme yöntemi'; end if;
  if p_provider = 'external' and not internal.external_link_ok(p_workspace_id, auth.uid(), v_url) then
    raise exception 'Bağlantı kabul edilmedi: https ile başlayan ve izin verilen bir adres (ör. Zoom, Meet, Teams) olmalı; kurum dış bağlantıyı kapatmış olabilir.';
  end if;
  insert into internal.expert_call_links (workspace_id, expert_id, provider, url, updated_at)
  values (p_workspace_id, auth.uid(), p_provider, v_url, now())
  on conflict (workspace_id, expert_id)
  do update set provider = excluded.provider, url = coalesce(excluded.url, internal.expert_call_links.url),
                updated_at = now();
end $$;

-- Uzman: randevuya özel bağlantı (boş = kaldır).
create function public.set_appointment_link(p_id uuid, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_url text := nullif(trim(coalesce(p_url, '')), '');
begin
  select * into a from public.appointments where id = p_id;
  if not found or a.expert_id <> (select auth.uid()) or a.status <> 'scheduled' then
    raise exception 'Randevu bulunamadı ya da değiştirilemez';
  end if;
  if v_url is null then
    delete from internal.appointment_links where appointment_id = p_id;
    return;
  end if;
  if not internal.external_link_ok(a.workspace_id, a.expert_id, v_url) then
    raise exception 'Bağlantı kabul edilmedi: https ile başlayan ve izin verilen bir adres (ör. Zoom, Meet, Teams) olmalı.';
  end if;
  insert into internal.appointment_links (appointment_id, url) values (p_id, v_url)
  on conflict (appointment_id) do update set url = excluded.url;
end $$;

create function public.appointment_link(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select l.url from internal.appointment_links l
  join public.appointments a on a.id = l.appointment_id
  where l.appointment_id = p_id and a.expert_id = (select auth.uid());
$$;

-- Katılma durumu: dış bağlantı yalnız pencere içinde ve yalnız iki katılımcıya döner.
drop function public.call_state(uuid);
create function public.call_state(p_appointment_id uuid)
returns table (can_join boolean, opens_at timestamptz, closes_at timestamptz, reason text,
               provider text, external_url text)
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.appointments;
  w record;
  v_uid uuid := (select auth.uid());
  v_link text;
  v_ok boolean;
begin
  select * into a from public.appointments where id = p_appointment_id;
  if not found or v_uid is null or v_uid not in (a.expert_id, a.client_id) then
    return query select false, null::timestamptz, null::timestamptz, 'Randevu bulunamadı.', null::text, null::text;
    return;
  end if;
  select * into w from internal.call_window(a);
  v_link := internal.call_link(a);
  v_ok := a.status = 'scheduled' and a.mode = 'online' and now() between w.opens_at and w.closes_at
          and (w.enabled or v_link is not null);
  return query select v_ok, w.opens_at, w.closes_at,
    case
      when a.status <> 'scheduled' then 'Bu randevu artık geçerli değil.'
      when a.mode <> 'online' then 'Bu randevu yüz yüze.'
      when not w.enabled and v_link is null then 'Görüntülü görüşme kapalı.'
      when now() < w.opens_at then 'Görüşme henüz açılmadı.'
      when now() > w.closes_at then 'Görüşme süresi doldu.'
    end,
    case when v_link is null then 'imustro' else 'external' end,
    case when v_ok then v_link end;
end $$;
revoke all on function public.call_state(uuid) from public, anon;
grant execute on function public.call_state(uuid) to authenticated;

-- Giriş kodu: telefon (uzun, 2 dk) ya da bilgisayar (kısa, ayardaki dakika; yenisi eskisini siler).
drop function public.create_call_code(uuid);
create function public.create_call_code(p_appointment_id uuid, p_desktop boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  w record;
  v_uid uuid := (select auth.uid());
  v_code text;
  v_min int;
begin
  select * into a from public.appointments where id = p_appointment_id;
  if not found or v_uid is null or v_uid not in (a.expert_id, a.client_id) then
    raise exception 'Bu görüşmeye katılamazsın.';
  end if;
  if a.status <> 'scheduled' then raise exception 'Bu randevu artık geçerli değil.'; end if;
  if a.mode <> 'online' then raise exception 'Bu randevu yüz yüze.'; end if;
  if internal.call_link(a) is not null then raise exception 'Bu görüşme uzmanın kendi bağlantısıyla yapılır.'; end if;
  select * into w from internal.call_window(a);
  if not w.enabled then raise exception 'Görüntülü görüşme kapalı.'; end if;
  if now() < w.opens_at then
    raise exception 'Görüşme % itibarıyla açılacak.',
      to_char(w.opens_at at time zone internal.user_tz(v_uid), 'HH24:MI');
  end if;
  if now() > w.closes_at then raise exception 'Görüşme süresi doldu.'; end if;
  delete from internal.call_codes where expires_at < now() - interval '1 day';
  if p_desktop then
    delete from internal.call_codes
    where appointment_id = a.id and user_id = v_uid and desktop and used_at is null;
    v_min := (internal.ws_setting(a.workspace_id, 'sessions.video_desktop_code_minutes', '10', a.expert_id))::text::int;
    v_code := internal.random_code(8);
  else
    v_min := 2;
    v_code := internal.random_secret();
  end if;
  insert into internal.call_codes (code_hash, appointment_id, user_id, role, expires_at, desktop)
  values (internal.hash_secret(v_code), a.id, v_uid,
          case when v_uid = a.expert_id then 'expert' else 'client' end,
          now() + make_interval(mins => v_min), p_desktop);
  return v_code;
end $$;
revoke all on function public.create_call_code(uuid, boolean) from public, anon;
grant execute on function public.create_call_code(uuid, boolean) to authenticated;

-- Kod çözme: kısa kod büyük/küçük harf ve tire/boşluk duyarsız. Hatalı deneme sayılır;
-- son 10 dakikada 60'tan fazla hata varsa bir süre hiçbir kod kabul edilmez.
-- Hata mesajı randevu ya da kişi hakkında bilgi vermez.
create or replace function public.redeem_call_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c internal.call_codes;
  a public.appointments;
  w record;
  v_secret text := internal.random_secret();
  v_other uuid;
  v_short text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if (select count(*) from internal.call_code_failures where at > now() - interval '10 minutes') > 60 then
    raise exception 'Çok fazla hatalı deneme yapıldı. Birkaç dakika sonra yeniden dene.';
  end if;
  update internal.call_codes set used_at = now()
  where code_hash in (internal.hash_secret(coalesce(p_code, '')), internal.hash_secret(v_short))
    and used_at is null and expires_at > now()
  returning * into c;
  if not found then
    insert into internal.call_code_failures default values;
    delete from internal.call_code_failures where at < now() - interval '1 hour';
    raise exception 'Kod geçersiz ya da süresi dolmuş. Uygulamadan yeni kod al.';
  end if;
  select * into a from public.appointments where id = c.appointment_id;
  select * into w from internal.call_window(a);
  if a.status <> 'scheduled' or a.mode <> 'online' or not w.enabled
     or internal.call_link(a) is not null or now() not between w.opens_at and w.closes_at then
    raise exception 'Bu görüşmeye şu an girilemez.';
  end if;
  insert into internal.call_secrets (secret_hash, appointment_id, user_id, role, expires_at)
  values (internal.hash_secret(v_secret), a.id, c.user_id, c.role, w.closes_at);
  insert into public.call_sessions (appointment_id, workspace_id) values (a.id, a.workspace_id)
  on conflict (appointment_id) do nothing;
  if c.role = 'expert' then
    update public.call_sessions set expert_joined_at = coalesce(expert_joined_at, now())
    where appointment_id = a.id;
  else
    update public.call_sessions set client_joined_at = coalesce(client_joined_at, now())
    where appointment_id = a.id;
  end if;
  v_other := case when c.role = 'expert' then a.client_id else a.expert_id end;
  return jsonb_build_object(
    'secret', v_secret,
    'appointmentId', a.id,
    'identity', c.user_id,
    'role', c.role,
    'desktop', c.desktop,
    'name', (select coalesce(display_name, '') from public.profiles where id = c.user_id),
    'otherName', (select coalesce(display_name, '') from public.profiles where id = v_other),
    'startsAt', a.starts_at,
    'durationMin', a.duration_min,
    'closesAt', w.closes_at,
    'maxQuality', w.max_quality,
    'started', (select started_at is not null and ended_at is null
                from public.call_sessions where appointment_id = a.id));
end $$;

-- Yüz yüze/erteleme/iptal: randevuya özel bağlantı kalır (uzman yine görür); kodlar zaten silinir.

revoke all on function public.my_call_link(uuid), public.set_my_call_link(uuid, text, text),
  public.set_appointment_link(uuid, text), public.appointment_link(uuid) from public, anon;
grant execute on function public.my_call_link(uuid), public.set_my_call_link(uuid, text, text),
  public.set_appointment_link(uuid, text), public.appointment_link(uuid) to authenticated;
