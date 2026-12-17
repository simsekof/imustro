-- Görüntülü görüşme (1'e 1, LiveKit). Kayıt, döküm, içerik YOK: yalnız
-- kim ne zaman girdi, görüşme ne zaman başladı/bitti saklanır.
--
-- Akış: uygulama/panel oturumu açık kullanıcı create_call_code ile kısa ömürlü,
-- tek kullanımlık bir kod alır ve görüşme sayfasını açar. Sayfa kodu `call`
-- Edge Function'ına verir; fonksiyon redeem_call_code ile kodu bir görüşme
-- sırrına çevirir ve LiveKit giriş jetonu üretir. Kodla/sırla yalnız o
-- randevunun görüşmesine girilebilir; danışan verisi okunamaz.

-- Randevu türü: yüz yüze randevuda görüşme düğmesi çıkmaz. Mevcutlar çevrim içi.
alter table public.appointments
  add column mode text not null default 'online' check (mode in ('online', 'in_person'));

create function public.set_appointment_mode(p_id uuid, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_mode not in ('online', 'in_person') then raise exception 'Geçersiz randevu türü'; end if;
  update public.appointments set mode = p_mode, updated_at = now()
  where id = p_id and expert_id = (select auth.uid()) and status = 'scheduled';
  if not found then raise exception 'Randevu bulunamadı ya da değiştirilemez'; end if;
end $$;
revoke all on function public.set_appointment_mode(uuid, text) from public, anon;
grant execute on function public.set_appointment_mode(uuid, text) to authenticated;

-- Görüşme kaydı (randevu başına bir satır). İçerik yok.
create table public.call_sessions (
  appointment_id   uuid primary key references public.appointments (id) on delete cascade,
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  expert_joined_at timestamptz,
  client_joined_at timestamptz,
  started_at       timestamptz,
  ended_at         timestamptz
);
alter table public.call_sessions enable row level security;
create policy participant_read on public.call_sessions for select to authenticated
  using (exists (select 1 from public.appointments a
                 where a.id = appointment_id
                   and (a.expert_id = (select auth.uid()) or a.client_id = (select auth.uid()))));
grant select on public.call_sessions to authenticated;
grant all on public.call_sessions to service_role;

-- Tek kullanımlık giriş kodları ve görüşme sırları: yalnız özetleri (sha256) saklanır.
create table internal.call_codes (
  code_hash      text primary key,
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  role           text not null check (role in ('expert', 'client')),
  expires_at     timestamptz not null,
  used_at        timestamptz
);
create index call_codes_exp_idx on internal.call_codes (expires_at);

create table internal.call_secrets (
  secret_hash    text primary key,
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  role           text not null check (role in ('expert', 'client')),
  expires_at     timestamptz not null
);

create function internal.hash_secret(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex');
$$;

-- 244 bit rastgele (iki gen_random_uuid; pgcrypto gerekmez).
create function internal.random_secret() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

-- Görüşmeye girilebilecek zaman aralığı ve ayarlar (uzman > klinik > genel).
create function internal.call_window(a public.appointments,
  out opens_at timestamptz, out closes_at timestamptz, out enabled boolean, out max_quality text)
language sql stable security definer set search_path = '' as $$
  select
    a.starts_at - make_interval(mins => (internal.ws_setting(a.workspace_id,
      'sessions.video_join_before_minutes', '10', a.expert_id))::text::int),
    a.starts_at + make_interval(mins => a.duration_min + (internal.ws_setting(a.workspace_id,
      'sessions.video_join_after_end_minutes', '15', a.expert_id))::text::int),
    (internal.ws_setting(a.workspace_id, 'sessions.video_enabled', 'true', a.expert_id))::text::boolean,
    trim(both '"' from (internal.ws_setting(a.workspace_id, 'sessions.video_max_quality',
      '"720p"', a.expert_id))::text);
$$;

-- Uygulama/panel: "Görüşmeye katıl" düğmesi görünsün mü? (kod üretmez)
create function public.call_state(p_appointment_id uuid)
returns table (can_join boolean, opens_at timestamptz, closes_at timestamptz, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.appointments;
  w record;
  v_uid uuid := (select auth.uid());
begin
  select * into a from public.appointments where id = p_appointment_id;
  if not found or v_uid not in (a.expert_id, a.client_id) then
    return query select false, null::timestamptz, null::timestamptz, 'Randevu bulunamadı.'; return;
  end if;
  select * into w from internal.call_window(a);
  return query select
    (a.status = 'scheduled' and a.mode = 'online' and w.enabled
       and now() between w.opens_at and w.closes_at),
    w.opens_at, w.closes_at,
    case
      when a.status <> 'scheduled' then 'Bu randevu artık geçerli değil.'
      when a.mode <> 'online' then 'Bu randevu yüz yüze.'
      when not w.enabled then 'Görüntülü görüşme kapalı.'
      when now() < w.opens_at then 'Görüşme henüz açılmadı.'
      when now() > w.closes_at then 'Görüşme süresi doldu.'
    end;
end $$;
revoke all on function public.call_state(uuid) from public, anon;
grant execute on function public.call_state(uuid) to authenticated;

-- Oturumu açık katılımcıya 2 dakikalık, tek kullanımlık giriş kodu.
create function public.create_call_code(p_appointment_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  w record;
  v_uid uuid := (select auth.uid());
  v_code text := internal.random_secret();
begin
  select * into a from public.appointments where id = p_appointment_id;
  if not found or v_uid is null or v_uid not in (a.expert_id, a.client_id) then
    raise exception 'Bu görüşmeye katılamazsın.';
  end if;
  if a.status <> 'scheduled' then raise exception 'Bu randevu artık geçerli değil.'; end if;
  if a.mode <> 'online' then raise exception 'Bu randevu yüz yüze.'; end if;
  select * into w from internal.call_window(a);
  if not w.enabled then raise exception 'Görüntülü görüşme kapalı.'; end if;
  if now() < w.opens_at then
    raise exception 'Görüşme % itibarıyla açılacak.',
      to_char(w.opens_at at time zone internal.user_tz(v_uid), 'HH24:MI');
  end if;
  if now() > w.closes_at then raise exception 'Görüşme süresi doldu.'; end if;
  delete from internal.call_codes where expires_at < now() - interval '1 day';
  insert into internal.call_codes (code_hash, appointment_id, user_id, role, expires_at)
  values (internal.hash_secret(v_code), a.id, v_uid,
          case when v_uid = a.expert_id then 'expert' else 'client' end,
          now() + interval '2 minutes');
  return v_code;
end $$;
revoke all on function public.create_call_code(uuid) from public, anon;
grant execute on function public.create_call_code(uuid) to authenticated;

-- Görüşme sayfası (Edge Function üzerinden): kodu bir kez kullanır, görüşme
-- sırrı ve görüşme için gereken en az bilgiyi döner. Kodun kendisi yetkidir.
create function public.redeem_call_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c internal.call_codes;
  a public.appointments;
  w record;
  v_secret text := internal.random_secret();
  v_other uuid;
begin
  update internal.call_codes set used_at = now()
  where code_hash = internal.hash_secret(coalesce(p_code, '')) and used_at is null and expires_at > now()
  returning * into c;
  if not found then raise exception 'Giriş bağlantısının süresi dolmuş. Uygulamadan yeniden katıl.'; end if;
  select * into a from public.appointments where id = c.appointment_id;
  select * into w from internal.call_window(a);
  if a.status <> 'scheduled' or a.mode <> 'online' or not w.enabled
     or now() not between w.opens_at and w.closes_at then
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
    'name', (select coalesce(display_name, '') from public.profiles where id = c.user_id),
    'otherName', (select coalesce(display_name, '') from public.profiles where id = v_other),
    'startsAt', a.starts_at,
    'durationMin', a.duration_min,
    'closesAt', w.closes_at,
    'maxQuality', w.max_quality,
    'started', (select started_at is not null and ended_at is null
                from public.call_sessions where appointment_id = a.id));
end $$;
revoke all on function public.redeem_call_code(text) from public;
grant execute on function public.redeem_call_code(text) to anon, authenticated;

-- Görüşme sırrıyla: yeniden jeton almak (aynı sırla, süre içinde) ve
-- başladı/bitti işaretlemek. Başlatma ve bitirme yalnız uzmanın işidir.
create function public.call_event(p_secret text, p_event text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s internal.call_secrets;
  a public.appointments;
begin
  select * into s from internal.call_secrets
  where secret_hash = internal.hash_secret(coalesce(p_secret, '')) and expires_at > now();
  if not found then raise exception 'Görüşme oturumu sona erdi.'; end if;
  select * into a from public.appointments where id = s.appointment_id;
  if a.status <> 'scheduled' then raise exception 'Bu randevu artık geçerli değil.'; end if;
  if p_event = 'start' and s.role = 'expert' then
    update public.call_sessions set started_at = coalesce(started_at, now()), ended_at = null
    where appointment_id = a.id;
  elsif p_event = 'end' and s.role = 'expert' then
    update public.call_sessions set ended_at = now() where appointment_id = a.id;
  elsif p_event <> 'refresh' then
    raise exception 'Geçersiz işlem';
  end if;
  return jsonb_build_object('appointmentId', a.id, 'identity', s.user_id, 'role', s.role,
    'closesAt', s.expires_at,
    'name', (select coalesce(display_name, '') from public.profiles where id = s.user_id));
end $$;
revoke all on function public.call_event(text, text) from public;
grant execute on function public.call_event(text, text) to anon, authenticated;

-- Randevu ertelenir/iptal edilirse açık görüşme sırları geçersiz olur.
create function internal.revoke_call_secrets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'scheduled' or new.starts_at <> old.starts_at or new.mode <> 'online' then
    delete from internal.call_secrets where appointment_id = new.id;
    delete from internal.call_codes where appointment_id = new.id;
  end if;
  return new;
end $$;
create trigger appointments_revoke_calls after update on public.appointments
  for each row execute function internal.revoke_call_secrets();
