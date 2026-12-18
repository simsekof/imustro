-- =====================================================================
-- Sekreter rolü, danışan telefonu ve görüşme odaları.
--
-- Sekreter: takvimi yönetir, terapiyi görmez. Hiçbir terapi tablosuna (not,
-- yanıt, ölçek, duygu, program, mesaj, randevu notu) okuma politikası yoktur;
-- ekranlar yalnız güvenli sütunları dönen işlevlerle (agenda_board,
-- board_requests, secretary_clients, secretary_home) çalışır.
-- Kapsam: sekreter başına "tüm uzmanlar" ya da seçili uzmanlar; yetkiler
-- (iptal, istek, danışan, telefon, form, saatler) sekreter başına açılır/kapanır,
-- uzman kendi randevuları için ayrıca kapatabilir (en kısıtlı olan geçerli).
-- Randevu verme ve erteleme her zaman açık.
--
-- Odalar: odayı görüşme türü değil uzmanın nerede olduğu belirler.
--   yüz yüze -> oda gerekir; çevrim içi + uzman klinikte -> oda gerekir;
--   çevrim içi + uzman dışarıda -> gerekmez. Hiç aktif odası olmayan alanda
--   davranış eskisi gibidir. Çakışma (boşluk payı dahil) sunucuda, alan başına
--   kilitle denetlenir; bekleyen istek odayı da tutar.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Sekreter kapsamı ve yetkileri
-- ---------------------------------------------------------------------
create table public.secretary_scopes (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  secretary_id uuid not null references public.profiles (id) on delete cascade,
  all_experts  boolean not null default true,
  expert_ids   uuid[] not null default '{}' check (cardinality(expert_ids) <= 200),
  -- Kapalı yetkiler false; yazılmayan anahtar açık sayılır.
  perms        jsonb not null default '{}' check (jsonb_typeof(perms) = 'object'),
  -- KVKK gizlilik taahhüdü: onaylanmadan sekreter hiçbir şeye erişemez.
  confidentiality_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, secretary_id)
);
alter table public.secretary_scopes enable row level security;
create policy own_or_manager_read on public.secretary_scopes for select to authenticated
  using (secretary_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
grant select on public.secretary_scopes to authenticated;
grant all on public.secretary_scopes to service_role;

-- Uzmanın kendi randevuları için sekreterlere kapattığı yetkiler.
create table public.expert_secretary_limits (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  expert_id    uuid not null references public.profiles (id) on delete cascade,
  perms        jsonb not null default '{}' check (jsonb_typeof(perms) = 'object'),
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, expert_id)
);
alter table public.expert_secretary_limits enable row level security;
create policy own_or_manager_read on public.expert_secretary_limits for select to authenticated
  using (expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
grant select on public.expert_secretary_limits to authenticated;
grant all on public.expert_secretary_limits to service_role;

create function internal.secretary_perm_keys() returns text[]
language sql immutable as $$ select '{cancel,requests,clients,phone,intake,availability}'::text[] $$;

-- Yetki nesnesi yalnız bilinen anahtarlar ve true/false içerebilir.
create function internal.valid_perms(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) e
    where not (e.key = any (internal.secretary_perm_keys())) or jsonb_typeof(e.value) <> 'boolean');
$$;

-- Sekreter katılınca kapsam satırı açılır (varsayılan: tüm uzmanlar, tüm yetkiler).
create function internal.secretary_scope_on_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'secretary' then
    insert into public.secretary_scopes (workspace_id, secretary_id) values (new.workspace_id, new.user_id)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger workspace_members_secretary_scope after insert or update of role on public.workspace_members
  for each row execute function internal.secretary_scope_on_join();

-- Çağıran bu alanda sekreter mi ve bu uzmana bakıyor mu?
create function internal.secretary_covers(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, '{secretary}')
     and internal.is_member_as(p_ws, p_expert, internal.staff_roles())
     and exists (select 1 from public.secretary_scopes s
                 where s.workspace_id = p_ws and s.secretary_id = (select auth.uid())
                   and s.confidentiality_at is not null
                   and (s.all_experts or p_expert = any (s.expert_ids)));
$$;

-- Sekreterin alan düzeyindeki yetkisi (uzmandan bağımsız: ör. yeni danışan).
create function internal.secretary_ws_can(p_ws uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, '{secretary}') and exists (
    select 1 from public.secretary_scopes s
    where s.workspace_id = p_ws and s.secretary_id = (select auth.uid()) and s.confidentiality_at is not null
      and (p_perm = 'book' or coalesce((s.perms ->> p_perm)::boolean, true)));
$$;

-- Sekreter bu uzman için bunu yapabilir mi? 'book' (ver, ertele, geldi/gelmedi) hep açık.
create function internal.secretary_can(p_ws uuid, p_expert uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.secretary_covers(p_ws, p_expert)
     and internal.secretary_ws_can(p_ws, p_perm)
     and (p_perm = 'book' or coalesce((
           select (l.perms ->> p_perm)::boolean from public.expert_secretary_limits l
           where l.workspace_id = p_ws and l.expert_id = p_expert), true));
$$;

-- Danışanın bu alandaki uzmanları (kayıt, atama, randevu).
create function internal.client_experts(p_ws uuid, p_client uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select e.expert_id x from public.enrollments e where e.workspace_id = p_ws and e.client_id = p_client
    union select a.expert_id from public.assignments a where a.workspace_id = p_ws and a.client_id = p_client
    union select a.expert_id from public.appointments a where a.workspace_id = p_ws and a.client_id = p_client
  ) t where x is not null;
$$;

-- Sekreter bu danışanla ilgilenebilir mi: baktığı bir uzmanın danışanı ya da henüz uzmansız.
create function internal.secretary_client_ok(p_ws uuid, p_client uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v uuid[];
begin
  if not (internal.has_ws_role(p_ws, '{secretary}') and internal.is_member_as(p_ws, p_client, '{client}')) then
    return false;
  end if;
  v := internal.client_experts(p_ws, p_client);
  return cardinality(v) = 0 or exists (select 1 from unnest(v) e where internal.secretary_covers(p_ws, e));
end $$;

-- Uzmanın kendisi, yönetici ya da yetkili sekreter.
create function internal.can_act_for(p_ws uuid, p_expert uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_expert = (select auth.uid()) and internal.has_ws_role(p_ws, internal.staff_roles()))
      or internal.has_ws_role(p_ws, internal.manager_roles())
      or internal.secretary_can(p_ws, p_expert, p_perm);
$$;

-- Sekreter alanın adını, markasını ve uzmanların uygun saatlerini okuyabilir.
create policy secretary_read on public.workspaces for select to authenticated
  using (id = any ((select internal.my_ws('{secretary}'))::uuid[]));
create policy secretary_read on public.workspace_branding for select to authenticated
  using (workspace_id = any ((select internal.my_ws('{secretary}'))::uuid[]));
create policy secretary_read on public.expert_availability for select to authenticated
  using (internal.secretary_covers(workspace_id, expert_id));

-- Personel, alanındaki sekreterlerin adını görür ("Randevuyu X verdi").
create or replace function internal.my_visible_profiles() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct u), '{}') from (
    select (select auth.uid()) as u
    union
    select user_id from public.workspace_members
    where workspace_id = any (internal.my_ws(internal.manager_roles()))
    union
    select user_id from public.workspace_members
    where workspace_id = any (internal.my_ws('{owner,admin,expert,client}'))
      and role = any (internal.staff_roles()) and status = 'active'
    union
    select user_id from public.workspace_members
    where workspace_id = any (internal.my_ws(internal.staff_roles()))
      and role = 'secretary' and status = 'active'
    union
    select unnest(internal.my_clients())
  ) x;
$$;

-- Yönetici: sekreterin hangi uzmanlara baktığı ve yetkileri.
create function public.set_secretary_scope(p_workspace_id uuid, p_secretary_id uuid, p_all boolean,
                                           p_expert_ids uuid[], p_perms jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if not internal.is_member_as(p_workspace_id, p_secretary_id, '{secretary}') then
    raise exception 'Bu kişi bu alanda sekreter değil' using errcode = 'check_violation';
  end if;
  if not internal.valid_perms(coalesce(p_perms, '{}')) then
    raise exception 'Geçersiz yetki listesi' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(coalesce(p_expert_ids, '{}')) e
             where not internal.is_member_as(p_workspace_id, e, internal.staff_roles())) then
    raise exception 'Listede bu alanın uzmanı olmayan biri var' using errcode = 'check_violation';
  end if;
  insert into public.secretary_scopes (workspace_id, secretary_id, all_experts, expert_ids, perms)
  values (p_workspace_id, p_secretary_id, coalesce(p_all, false),
          array(select distinct e from unnest(coalesce(p_expert_ids, '{}')) e), coalesce(p_perms, '{}'))
  on conflict (workspace_id, secretary_id) do update
    set all_experts = excluded.all_experts, expert_ids = excluded.expert_ids, perms = excluded.perms,
        updated_at = now();
end $$;

-- Sekreter: gizlilik taahhüdünü onaylar (bir kez; tarih saklanır).
create function public.accept_secretary_terms(p_workspace_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v timestamptz;
begin
  update public.secretary_scopes set confidentiality_at = coalesce(confidentiality_at, now())
  where workspace_id = p_workspace_id and secretary_id = auth.uid()
    and internal.has_ws_role(p_workspace_id, '{secretary}')
  returning confidentiality_at into v;
  if v is null then
    raise exception 'Bu alanda sekreter değilsiniz' using errcode = 'insufficient_privilege';
  end if;
  return v;
end $$;

-- Uzman: kendi randevuları için sekreterlere kapattığı yetkiler.
create function public.set_my_secretary_limits(p_workspace_id uuid, p_perms jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if not internal.valid_perms(coalesce(p_perms, '{}')) then
    raise exception 'Geçersiz yetki listesi' using errcode = 'check_violation';
  end if;
  insert into public.expert_secretary_limits (workspace_id, expert_id, perms)
  values (p_workspace_id, auth.uid(), coalesce(p_perms, '{}'))
  on conflict (workspace_id, expert_id) do update set perms = excluded.perms, updated_at = now();
end $$;

-- Uzman: bana bakan sekreterler ve kendi kısıtlarım.
create function public.my_secretaries(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'secretaries', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.secretary_id, 'name', p.display_name) order by p.display_name)
      from public.secretary_scopes s
      join public.workspace_members m on m.workspace_id = s.workspace_id and m.user_id = s.secretary_id
        and m.role = 'secretary' and m.status = 'active'
      join public.profiles p on p.id = s.secretary_id
      where s.workspace_id = p_workspace_id and (s.all_experts or auth.uid() = any (s.expert_ids))), '[]'),
    'limits', coalesce((select l.perms from public.expert_secretary_limits l
                        where l.workspace_id = p_workspace_id and l.expert_id = auth.uid()), '{}'));
end $$;

-- ---------------------------------------------------------------------
-- 2) Danışan telefonu (ayrı tablo: profillerde herkese açık sütun yok)
-- ---------------------------------------------------------------------
create table public.client_contacts (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  phone        text not null check (phone ~ '^\+?[0-9 ()-]{7,24}$'),
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, client_id)
);
alter table public.client_contacts enable row level security;
-- Danışanın kendisi, kendi uzmanı ve yönetici. Sekreter yalnız işlevlerle (yetkiyle).
create policy visible_read on public.client_contacts for select to authenticated
  using (client_id = (select auth.uid()) or internal.is_my_client(workspace_id, client_id));
grant select on public.client_contacts to authenticated;
grant all on public.client_contacts to service_role;

create function internal.clean_phone(p text) returns text
language sql immutable as $$ select nullif(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'), '') $$;

create function public.set_client_phone(p_workspace_id uuid, p_client_id uuid, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v text := internal.clean_phone(p_phone);
begin
  if not (internal.is_my_client(p_workspace_id, p_client_id)
          or (internal.secretary_ws_can(p_workspace_id, 'clients')
              and internal.secretary_client_ok(p_workspace_id, p_client_id))) then
    raise exception 'Bu danışanın telefonunu değiştiremezsiniz' using errcode = 'insufficient_privilege';
  end if;
  if v is null then
    delete from public.client_contacts where workspace_id = p_workspace_id and client_id = p_client_id;
    return;
  end if;
  insert into public.client_contacts (workspace_id, client_id, phone, updated_by)
  values (p_workspace_id, p_client_id, v, auth.uid())
  on conflict (workspace_id, client_id) do update
    set phone = excluded.phone, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Danışan kendi numarasını (danışan olduğu tüm alanlarda) düzeltir; boş bırakırsa siler.
create function public.set_my_phone(p_phone text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v text := internal.clean_phone(p_phone);
  n integer;
begin
  if v is null then
    delete from public.client_contacts where client_id = auth.uid();
    return 0;
  end if;
  insert into public.client_contacts (workspace_id, client_id, phone, updated_by)
  select m.workspace_id, auth.uid(), v, auth.uid() from public.workspace_members m
  where m.user_id = auth.uid() and m.role = 'client' and m.status = 'active'
  on conflict (workspace_id, client_id) do update
    set phone = excluded.phone, updated_by = excluded.updated_by, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Sekreter ya da yönetici: yeni danışan için tek kullanımlık davet kodu.
create function public.create_client_invite(p_workspace_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
begin
  if not (internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or internal.secretary_ws_can(p_workspace_id, 'clients')) then
    raise exception 'Yeni danışan ekleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  insert into public.workspace_invites (workspace_id, role, max_uses, expires_at, created_by)
  values (p_workspace_id, 'client', 1, now() + interval '14 days', auth.uid())
  returning code into v_code;
  return v_code;
end $$;

-- ---------------------------------------------------------------------
-- 3) Odalar
-- ---------------------------------------------------------------------
create table public.rooms (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- İleride şube: şimdilik boş kalır.
  branch_id    uuid,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  note         text not null default '' check (char_length(note) <= 200),
  -- Açık olduğu aralıklar [{weekday 1-7, start "09:00", end "19:00"}]; boş = her zaman.
  hours        jsonb not null default '[]' check (jsonb_typeof(hours) = 'array' and jsonb_array_length(hours) <= 50),
  tz           text not null default 'Europe/Istanbul' check (tz ~ '^[A-Za-z_]+(/[A-Za-z_+-]+)*$'),
  active       boolean not null default true,
  sort         integer not null default 0,
  created_at   timestamptz not null default now()
);
create index rooms_ws_idx on public.rooms (workspace_id) where active;
alter table public.rooms enable row level security;
-- Oda adı hassas değil: alanın her üyesi (danışan kendi randevusundaki adı görür).
create policy member_read on public.rooms for select to authenticated
  using (workspace_id = any ((select internal.my_ws('{owner,admin,expert,client,secretary}'))::uuid[]));
grant select on public.rooms to authenticated;
grant all on public.rooms to service_role;

-- Uzmanın oda alışkanlığı: tercih ettiği oda (boş = boş olan) ve çevrim içinde nerede olduğu.
create table public.expert_room_prefs (
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  expert_id     uuid not null references public.profiles (id) on delete cascade,
  room_id       uuid references public.rooms (id) on delete set null,
  online_onsite boolean not null default true,
  updated_at    timestamptz not null default now(),
  primary key (workspace_id, expert_id)
);
alter table public.expert_room_prefs enable row level security;
create policy staff_read on public.expert_room_prefs for select to authenticated
  using (workspace_id = any ((select internal.my_ws('{owner,admin,expert,secretary}'))::uuid[]));
grant select on public.expert_room_prefs to authenticated;
grant all on public.expert_room_prefs to service_role;

alter table public.appointments
  add column room_id uuid references public.rooms (id) on delete set null,
  -- Uzman klinikte mi? Yüz yüzede hep true; odası olmayan alanda null.
  add column onsite boolean,
  add column updated_by uuid references public.profiles (id) on delete set null;
create index appointments_room_idx on public.appointments (room_id, starts_at) where room_id is not null;

alter table public.appointment_requests
  add column mode text not null default 'online' check (mode in ('online', 'in_person')),
  add column onsite boolean,
  add column room_id uuid references public.rooms (id) on delete set null;
create index appointment_requests_room_idx on public.appointment_requests (room_id, starts_at)
  where room_id is not null and status = 'pending';

-- Son değiştiren her güncellemede kendiliğinden yazılır.
create function internal.appointments_touch_by() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select auth.uid()) is not null then new.updated_by := (select auth.uid()); end if;
  return new;
end $$;
create trigger appointments_touch_by before update on public.appointments
  for each row execute function internal.appointments_touch_by();

create function internal.rooms_enabled(p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rooms r where r.workspace_id = p_ws and r.active);
$$;

create function internal.expert_onsite_default(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.online_onsite from public.expert_room_prefs p
                   where p.workspace_id = p_ws and p.expert_id = p_expert), true);
$$;

-- Uzman klinikte mi (kaydedilecek değer): yüz yüze hep evet; oda yoksa bilinmez.
create function internal.normalize_onsite(p_ws uuid, p_expert uuid, p_mode text, p_onsite boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_mode = 'in_person' then true
              when not internal.rooms_enabled(p_ws) then null
              else coalesce(p_onsite, internal.expert_onsite_default(p_ws, p_expert)) end;
$$;

create function internal.room_needed(p_ws uuid, p_mode text, p_onsite boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.rooms_enabled(p_ws) and (p_mode = 'in_person' or coalesce(p_onsite, false));
$$;

-- Oda bu aralıkta açık mı (saat listesi boşsa her zaman açık)?
create function internal.room_open(p_room public.rooms, p_start timestamptz, p_minutes integer) returns boolean
language sql stable set search_path = '' as $$
  select p_room.active and (jsonb_array_length(p_room.hours) = 0 or exists (
    select 1 from jsonb_array_elements(p_room.hours) h
    where (h ->> 'weekday')::integer = extract(isodow from (p_start at time zone p_room.tz))
      and (h ->> 'start')::time <= (p_start at time zone p_room.tz)::time
      and (h ->> 'end')::time >= ((p_start + make_interval(mins => p_minutes)) at time zone p_room.tz)::time
      and ((p_start + make_interval(mins => p_minutes)) at time zone p_room.tz)::date
          = (p_start at time zone p_room.tz)::date));
$$;

-- Oda boş mu: açık ve (boşluk payıyla) ne randevu ne bekleyen istek çakışıyor.
create function internal.room_free(p_room uuid, p_start timestamptz, p_minutes integer,
                                   p_except_appt uuid, p_except_req uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with r as (select * from public.rooms where id = p_room),
       b as (select (internal.ws_setting((select workspace_id from r), 'rooms.buffer_minutes', '10'))::text::integer m)
  select exists (select 1 from r where internal.room_open(r, p_start, p_minutes))
     and not exists (
       select 1 from (
         select a.id, a.starts_at, a.duration_min from public.appointments a
         where a.room_id = p_room and a.status = 'scheduled' and a.id is distinct from p_except_appt
         union all
         select q.id, q.starts_at, q.duration_min from public.appointment_requests q
         where q.room_id = p_room and q.status = 'pending' and q.expires_at > now() and q.starts_at > now()
           and q.id is distinct from p_except_req
       ) x, b
       where x.starts_at < p_start + make_interval(mins => p_minutes + b.m)
         and x.starts_at + make_interval(mins => x.duration_min + b.m) > p_start);
$$;

-- Boş oda öner: önce p_first (ör. randevunun şimdiki odası), sonra uzmanın tercihi, sonra sıra.
create function internal.pick_room(p_ws uuid, p_expert uuid, p_start timestamptz, p_minutes integer,
                                   p_except_appt uuid, p_except_req uuid, p_first uuid default null)
returns uuid
language sql stable security definer set search_path = '' as $$
  select r.id from public.rooms r
  left join public.expert_room_prefs p on p.workspace_id = p_ws and p.expert_id = p_expert
  where r.workspace_id = p_ws and r.active
    and internal.room_free(r.id, p_start, p_minutes, p_except_appt, p_except_req)
  order by (r.id = p_first) desc nulls last, (r.id = p.room_id) desc nulls last, r.sort, r.name
  limit 1;
$$;

-- Gerekiyorsa oda bulur ya da seçileni denetler; alan başına kilitle (eşzamanlı iki kayıt olmaz).
create function internal.resolve_room(p_ws uuid, p_expert uuid, p_needed boolean, p_room uuid,
                                      p_start timestamptz, p_minutes integer,
                                      p_except_appt uuid, p_except_req uuid, p_first uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  if not p_needed then return null; end if;
  perform pg_advisory_xact_lock(hashtext('room:' || p_ws::text));
  if p_room is not null then
    if not exists (select 1 from public.rooms where id = p_room and workspace_id = p_ws)
       or not internal.room_free(p_room, p_start, p_minutes, p_except_appt, p_except_req) then
      raise exception 'Seçilen oda bu saatte dolu ya da kapalı' using errcode = 'exclusion_violation';
    end if;
    return p_room;
  end if;
  v := internal.pick_room(p_ws, p_expert, p_start, p_minutes, p_except_appt, p_except_req, p_first);
  if v is null then
    raise exception 'Bu saatte boş oda yok' using errcode = 'exclusion_violation';
  end if;
  return v;
end $$;

-- Yönetici: oda ekle / düzenle / pasif yap. Döner: {id, future} (pasifte ileri tarihli randevu sayısı).
create function public.save_room(p_workspace_id uuid, p_id uuid, p_name text, p_note text default '',
                                 p_hours jsonb default '[]', p_active boolean default true, p_sort integer default 0)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
begin
  if not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_hours, '[]')) h
             where (h ->> 'weekday')::integer not between 1 and 7
                or (h ->> 'end')::time <= (h ->> 'start')::time) then
    raise exception 'Geçersiz açık saat' using errcode = 'check_violation';
  end if;
  if v_id is null then
    insert into public.rooms (workspace_id, name, note, hours, active, sort)
    values (p_workspace_id, btrim(p_name), coalesce(p_note, ''), coalesce(p_hours, '[]'), coalesce(p_active, true),
            coalesce(p_sort, 0))
    returning id into v_id;
  else
    update public.rooms set name = btrim(p_name), note = coalesce(p_note, ''), hours = coalesce(p_hours, '[]'),
                            active = coalesce(p_active, true), sort = coalesce(p_sort, 0)
    where id = v_id and workspace_id = p_workspace_id;
    if not found then raise exception 'Oda bulunamadı' using errcode = 'no_data_found'; end if;
  end if;
  return jsonb_build_object('id', v_id, 'future',
    (select count(*) from public.appointments a
     where a.room_id = v_id and a.status = 'scheduled' and a.starts_at > now()));
end $$;

-- Hiç kullanılmamış oda silinir; geçmişi olan oda silinmez (pasif yapılır).
create function public.delete_room(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
begin
  select * into r from public.rooms where id = p_id;
  if r.id is null or not internal.has_ws_role(r.workspace_id, internal.manager_roles()) then
    raise exception 'Oda bulunamadı' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.appointments where room_id = p_id)
     or exists (select 1 from public.appointment_requests where room_id = p_id) then
    update public.rooms set active = false where id = p_id;
    return 'deactivated';
  end if;
  delete from public.rooms where id = p_id;
  return 'deleted';
end $$;

-- Uzman kendi tercihini, yönetici her uzmanınkini yazar.
create function public.set_expert_room_prefs(p_workspace_id uuid, p_expert_id uuid, p_room_id uuid,
                                             p_online_onsite boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not ((p_expert_id = auth.uid() and internal.has_ws_role(p_workspace_id, internal.staff_roles()))
          or internal.has_ws_role(p_workspace_id, internal.manager_roles())) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if not internal.is_member_as(p_workspace_id, p_expert_id, internal.staff_roles()) then
    raise exception 'Bu kişi bu alanda uzman değil' using errcode = 'check_violation';
  end if;
  if p_room_id is not null and not exists (select 1 from public.rooms where id = p_room_id and workspace_id = p_workspace_id) then
    raise exception 'Oda bulunamadı' using errcode = 'no_data_found';
  end if;
  insert into public.expert_room_prefs (workspace_id, expert_id, room_id, online_onsite)
  values (p_workspace_id, p_expert_id, p_room_id, coalesce(p_online_onsite, true))
  on conflict (workspace_id, expert_id) do update
    set room_id = excluded.room_id, online_onsite = excluded.online_onsite, updated_at = now();
end $$;

-- ---------------------------------------------------------------------
-- 4) Randevu işlevleri: sekreter yetkisi + oda
-- ---------------------------------------------------------------------
create function internal.ensure_mode(p text) returns text
language plpgsql immutable as $$
begin
  if coalesce(p, '') not in ('online', 'in_person') then
    raise exception 'Geçersiz randevu türü' using errcode = 'check_violation';
  end if;
  return p;
end $$;

drop function public.book_appointment(uuid, uuid, timestamptz, integer, text, uuid);
create function public.book_appointment(p_workspace_id uuid, p_client_id uuid, p_starts_at timestamptz,
                                        p_duration integer, p_note text default '',
                                        p_expert_id uuid default null, p_mode text default 'online',
                                        p_room_id uuid default null, p_onsite boolean default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_mode text := internal.ensure_mode(coalesce(p_mode, 'online'));
  v_onsite boolean;
  v_room uuid;
  v_id uuid;
begin
  if not internal.is_member_as(p_workspace_id, v_expert, internal.staff_roles())
     or not ((internal.is_my_client(p_workspace_id, p_client_id)
              and (v_expert = auth.uid() or internal.has_ws_role(p_workspace_id, internal.manager_roles())))
             or (internal.secretary_can(p_workspace_id, v_expert, 'book')
                 and internal.secretary_client_ok(p_workspace_id, p_client_id))) then
    raise exception 'Bu danışana randevu verme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if not (p_duration = any (internal.allowed_durations(p_workspace_id, v_expert))) then
    raise exception 'Bu görüşme süresi kullanılamaz' using errcode = 'check_violation';
  end if;
  if p_starts_at < now() then
    raise exception 'Geçmiş bir zamana randevu verilemez' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || v_expert::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || p_client_id::text));
  if internal.appointment_conflict(v_expert, p_client_id, p_starts_at, p_duration,
       (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', v_expert))::text::integer, null) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  v_onsite := internal.normalize_onsite(p_workspace_id, v_expert, v_mode, p_onsite);
  v_room := internal.resolve_room(p_workspace_id, v_expert, internal.room_needed(p_workspace_id, v_mode, v_onsite),
                                  p_room_id, p_starts_at, p_duration, null, null);
  insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, created_by,
                                   mode, onsite, room_id)
  values (p_workspace_id, v_expert, p_client_id, p_starts_at, p_duration, auth.uid(), v_mode, v_onsite, v_room)
  returning id into v_id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, new_starts_at, note)
  values (v_id, p_workspace_id, auth.uid(), 'created', p_starts_at, left(coalesce(p_note, ''), 1000));
  return v_id;
end $$;

-- Değiştirebilecek kişi: danışan, uzman, yönetici ya da bu uzmana bakan sekreter.
create or replace function internal.lock_appointment(p_id uuid) returns public.appointments
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  by_client boolean;
begin
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not (a.client_id = auth.uid() or a.expert_id = auth.uid()
                          or internal.has_ws_role(a.workspace_id, internal.manager_roles())
                          or internal.secretary_can(a.workspace_id, a.expert_id, 'book')) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  by_client := a.client_id = auth.uid() and a.expert_id <> auth.uid();
  if a.status <> 'scheduled' then
    raise exception 'Bu randevu artık değiştirilemez' using errcode = 'check_violation';
  end if;
  if by_client and a.starts_at < now() + make_interval(hours =>
       (internal.ws_setting(a.workspace_id, 'sessions.client_change_min_hours', '0'))::text::integer) then
    raise exception 'Bu randevu için değişiklik süresi geçti; uzmanına mesaj yazabilirsin' using errcode = 'check_violation';
  end if;
  return a;
end $$;

-- Çağıran yalnız sekreter olarak mı yetkili (uzman, danışan ya da yönetici değil)?
create function internal.acting_as_secretary(a public.appointments) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() not in (a.client_id, a.expert_id)
     and not internal.has_ws_role(a.workspace_id, internal.manager_roles());
$$;

create or replace function public.reschedule_appointment(p_id uuid, p_starts_at timestamptz, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_client boolean;
  v_room uuid;
begin
  a := internal.lock_appointment(p_id);
  v_client := a.client_id = auth.uid() and a.expert_id <> auth.uid();
  perform pg_advisory_xact_lock(hashtext('appt:' || a.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || a.client_id::text));
  if p_starts_at < now() then
    raise exception 'Geçmiş bir zaman seçilemez' using errcode = 'check_violation';
  end if;
  if v_client then
    if not exists (select 1 from public.available_slots(a.expert_id, a.workspace_id, a.duration_min,
                     (p_starts_at at time zone 'UTC')::date - 1, 3, a.id) s where s = p_starts_at)
       or internal.appointment_conflict(a.expert_id, a.client_id, p_starts_at, a.duration_min, 0, a.id) then
      raise exception 'Bu saat uygun değil' using errcode = 'exclusion_violation';
    end if;
  elsif internal.appointment_conflict(a.expert_id, a.client_id, p_starts_at, a.duration_min,
          (internal.ws_setting(a.workspace_id, 'sessions.expert_buffer_minutes', '10', a.expert_id))::text::integer, a.id) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  -- Oda yeniden denetlenir: şimdiki oda boşsa kalır, değilse başka boş oda.
  v_room := internal.resolve_room(a.workspace_id, a.expert_id, internal.room_needed(a.workspace_id, a.mode, a.onsite),
                                  null, p_starts_at, a.duration_min, a.id, null, a.room_id);
  update public.appointments set starts_at = p_starts_at, room_id = v_room, updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, new_starts_at, note)
  values (a.id, a.workspace_id, auth.uid(), 'rescheduled', a.starts_at, p_starts_at, left(coalesce(p_note, ''), 1000));
end $$;

create or replace function public.cancel_appointment(p_id uuid, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  a := internal.lock_appointment(p_id);
  if internal.acting_as_secretary(a) and not internal.secretary_can(a.workspace_id, a.expert_id, 'cancel') then
    raise exception 'İptal yetkiniz kapalı' using errcode = 'insufficient_privilege';
  end if;
  update public.appointments set status = 'cancelled', updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, note)
  values (a.id, a.workspace_id, auth.uid(), 'cancelled', a.starts_at, left(coalesce(p_note, ''), 1000));
end $$;

create or replace function public.close_appointment(p_id uuid, p_status public.appointment_status)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())
                          or internal.secretary_can(a.workspace_id, a.expert_id, 'book')) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  if p_status not in ('completed', 'no_show') or a.status <> 'scheduled' then
    raise exception 'Bu randevu kapatılamaz' using errcode = 'check_violation';
  end if;
  update public.appointments set status = p_status, updated_at = now() where id = a.id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind)
  values (a.id, a.workspace_id, auth.uid(), p_status::text);
end $$;

-- Tür, yer ve oda birlikte (uzman, yönetici ya da sekreter).
create function public.set_appointment_place(p_id uuid, p_mode text, p_onsite boolean default null,
                                             p_room_id uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
  v_mode text := internal.ensure_mode(p_mode);
  v_onsite boolean;
  v_room uuid;
begin
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())
                          or internal.secretary_can(a.workspace_id, a.expert_id, 'book')) then
    raise exception 'Randevu bulunamadı ya da değiştirilemez' using errcode = 'no_data_found';
  end if;
  if a.status <> 'scheduled' then
    raise exception 'Randevu bulunamadı ya da değiştirilemez' using errcode = 'check_violation';
  end if;
  v_onsite := internal.normalize_onsite(a.workspace_id, a.expert_id, v_mode, coalesce(p_onsite,
                case when v_mode = 'online' then a.onsite end));
  v_room := internal.resolve_room(a.workspace_id, a.expert_id, internal.room_needed(a.workspace_id, v_mode, v_onsite),
                                  p_room_id, a.starts_at, a.duration_min, a.id, null, a.room_id);
  update public.appointments set mode = v_mode, onsite = v_onsite, room_id = v_room, updated_at = now()
  where id = a.id;
end $$;

create or replace function public.set_appointment_mode(p_id uuid, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.set_appointment_place(p_id, p_mode, null, null);
end $$;

-- Boş saatler: sekreter baktığı uzman için personel gibi sorar. p_mode verilirse ve
-- oda gerekiyorsa yalnız boş oda olan saatler döner (danışan randevu isterken).
drop function public.available_slots(uuid, uuid, integer, date, integer, uuid, boolean);
create function public.available_slots(p_expert_id uuid, p_workspace_id uuid, p_duration integer,
                                       p_from date default current_date, p_days integer default 14,
                                       p_except uuid default null, p_any boolean default false,
                                       p_mode text default null, p_onsite boolean default null)
returns setof timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  v_buffer integer := (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', p_expert_id))::text::integer;
  v_notice integer := (internal.ws_setting(p_workspace_id, 'sessions.client_change_min_hours', '0'))::text::integer;
  v_staff boolean;
  v_is_client boolean;
  v_room boolean;
  v_tz text := coalesce((select tz from public.expert_availability where expert_id = p_expert_id
                         and workspace_id = p_workspace_id limit 1), 'Europe/Istanbul');
  v_qs time := (internal.ws_setting(p_workspace_id, 'notifications.quiet_end', '"08:00"') #>> '{}')::time;
  v_qe time := (internal.ws_setting(p_workspace_id, 'notifications.quiet_start', '"22:00"') #>> '{}')::time;
  v_earliest timestamptz;
  d date;
  r record;
  t timestamptz;
begin
  v_staff := internal.has_ws_role(p_workspace_id, internal.staff_roles())
             or internal.secretary_covers(p_workspace_id, p_expert_id);
  v_is_client := not v_staff and internal.is_member_as(p_workspace_id, auth.uid(), '{client}');
  if not (v_staff or (v_is_client and internal.is_my_expert(p_workspace_id, p_expert_id))) then
    raise exception 'Bu uzmanın takvimini görme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_days < 1 or p_days > 60 then p_days := 14; end if;
  v_room := p_mode is not null and internal.room_needed(p_workspace_id, p_mode,
              internal.normalize_onsite(p_workspace_id, p_expert_id, p_mode, p_onsite));
  v_earliest := now() + make_interval(hours => case when v_is_client then v_notice else 0 end);
  for d in select generate_series(p_from, p_from + (p_days - 1), interval '1 day')::date loop
    for r in
      select a.start_time, a.end_time from public.expert_availability a
      where a.expert_id = p_expert_id and a.workspace_id = p_workspace_id
        and a.weekday = extract(isodow from d) and not (p_any and not v_is_client)
      union all
      select v_qs, v_qe where p_any and not v_is_client
      order by 1
    loop
      t := (d + r.start_time) at time zone v_tz;
      while t + make_interval(mins => p_duration) <= (d + r.end_time) at time zone v_tz loop
        if t >= v_earliest and not internal.appointment_conflict(p_expert_id, null, t, p_duration, v_buffer, p_except)
           and (not v_room or internal.pick_room(p_workspace_id, p_expert_id, t, p_duration, p_except, null) is not null) then
          return next t;
        end if;
        t := t + interval '15 minutes';
      end loop;
    end loop;
  end loop;
end $$;

create or replace function public.set_availability(p_workspace_id uuid, p_slots jsonb, p_tz text default 'Europe/Istanbul',
                                                   p_expert_id uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_expert uuid := coalesce(p_expert_id, auth.uid());
  v_n integer;
begin
  if not (v_expert = auth.uid() and internal.has_ws_role(p_workspace_id, internal.staff_roles())
          or internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or internal.secretary_can(p_workspace_id, v_expert, 'availability')) then
    raise exception 'Bu uzmanın saatlerini düzenleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 50 then
    raise exception 'Geçersiz saat listesi' using errcode = 'check_violation';
  end if;
  perform now() at time zone p_tz;
  delete from public.expert_availability where expert_id = v_expert and workspace_id = p_workspace_id;
  insert into public.expert_availability (workspace_id, expert_id, weekday, start_time, end_time, tz)
  select p_workspace_id, v_expert, (s ->> 'weekday')::smallint, (s ->> 'start')::time, (s ->> 'end')::time, p_tz
  from jsonb_array_elements(p_slots) s;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Ortak iç adım: tür, yer ve oda ile randevu.
drop function internal.insert_appointment(uuid, uuid, uuid, timestamptz, integer, text, uuid);
create function internal.insert_appointment(p_ws uuid, p_expert uuid, p_client uuid, p_start timestamptz,
                                            p_minutes integer, p_note text, p_actor uuid,
                                            p_mode text default 'online', p_onsite boolean default null,
                                            p_room uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, created_by,
                                   mode, onsite, room_id)
  values (p_ws, p_expert, p_client, p_start, p_minutes, p_actor, coalesce(p_mode, 'online'), p_onsite, p_room)
  returning id into v_id;
  insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, new_starts_at, note)
  values (v_id, p_ws, p_actor, 'created', p_start, left(coalesce(p_note, ''), 1000));
  return v_id;
end $$;

drop function public.request_appointment(uuid, uuid, timestamptz, integer, text);
create function public.request_appointment(p_workspace_id uuid, p_expert_id uuid, p_starts_at timestamptz,
                                           p_duration integer, p_note text default '',
                                           p_mode text default 'online')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rules jsonb;
  v_me uuid := auth.uid();
  v_mode text := internal.ensure_mode(coalesce(p_mode, 'online'));
  v_onsite boolean;
  v_room uuid;
  v_open integer;
  v_id uuid;
begin
  if not (internal.is_member_as(p_workspace_id, v_me, '{client}')
          and not internal.has_ws_role(p_workspace_id, internal.staff_roles())
          and internal.is_my_expert(p_workspace_id, p_expert_id)) then
    raise exception 'Bu uzmandan randevu alamazsın' using errcode = 'insufficient_privilege';
  end if;
  v_rules := internal.booking_rules(p_workspace_id, p_expert_id);
  if v_rules ->> 'mode' = 'off' then
    raise exception 'Uzmanın şu an uygulamadan randevu almıyor' using errcode = 'insufficient_privilege';
  end if;
  if not (p_duration = any (internal.allowed_durations(p_workspace_id, p_expert_id))) then
    raise exception 'Bu görüşme süresi kullanılamaz' using errcode = 'check_violation';
  end if;
  if p_starts_at < now() + make_interval(hours => (v_rules ->> 'minHours')::integer) then
    raise exception 'Bu saat için çok geç; en az % saat önceden alınabilir', v_rules ->> 'minHours'
      using errcode = 'check_violation';
  end if;
  if p_starts_at > now() + make_interval(days => (v_rules ->> 'maxDays')::integer) then
    raise exception 'En çok % gün sonrasına randevu alınabilir', v_rules ->> 'maxDays' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || p_expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || v_me::text));
  select (select count(*) from public.appointment_requests r
          where r.client_id = v_me and r.expert_id = p_expert_id and r.status = 'pending'
            and r.expires_at > now() and r.starts_at > now())
       + (select count(*) from public.appointments a
          where a.client_id = v_me and a.expert_id = p_expert_id and a.status = 'scheduled' and a.starts_at > now())
    into v_open;
  if v_open >= (v_rules ->> 'maxOpen')::integer then
    raise exception 'Bu uzmanla zaten bekleyen ya da yaklaşan randevun var' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.available_slots(p_expert_id, p_workspace_id, p_duration,
                   ((p_starts_at at time zone 'UTC')::date - 1), 3) s where s = p_starts_at)
     or internal.appointment_conflict(p_expert_id, v_me, p_starts_at, p_duration, 0, null) then
    raise exception 'Bu saat uygun değil' using errcode = 'exclusion_violation';
  end if;
  v_onsite := internal.normalize_onsite(p_workspace_id, p_expert_id, v_mode, null);
  v_room := internal.resolve_room(p_workspace_id, p_expert_id, internal.room_needed(p_workspace_id, v_mode, v_onsite),
                                  null, p_starts_at, p_duration, null, null);
  if v_rules ->> 'mode' = 'direct' then
    v_id := internal.insert_appointment(p_workspace_id, p_expert_id, v_me, p_starts_at, p_duration, p_note, v_me,
                                        v_mode, v_onsite, v_room);
    return jsonb_build_object('kind', 'appointment', 'id', v_id);
  end if;
  insert into public.appointment_requests (workspace_id, expert_id, client_id, starts_at, duration_min,
                                           requested_by, note, expires_at, mode, onsite, room_id)
  values (p_workspace_id, p_expert_id, v_me, p_starts_at, p_duration, 'client', left(coalesce(p_note, ''), 1000),
          least(p_starts_at, now() + make_interval(hours => (v_rules ->> 'requestHours')::integer)),
          v_mode, v_onsite, v_room)
  returning id into v_id;
  return jsonb_build_object('kind', 'request', 'id', v_id);
end $$;

-- İsteği yanıtlayabilecek kişi: karşı taraf; danışanın isteğini yönetici ve yetkili sekreter de.
create or replace function internal.lock_request(p_id uuid, p_as_requester boolean default false)
returns public.appointment_requests
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests;
  v_ok boolean;
  v_staff boolean;
begin
  select * into r from public.appointment_requests where id = p_id for update;
  if r.id is null then
    raise exception 'İstek bulunamadı' using errcode = 'no_data_found';
  end if;
  v_staff := r.expert_id = auth.uid() or internal.has_ws_role(r.workspace_id, internal.manager_roles())
             or internal.secretary_can(r.workspace_id, r.expert_id, 'requests');
  if p_as_requester then
    v_ok := (r.requested_by = 'client' and r.client_id = auth.uid()) or (r.requested_by = 'expert' and v_staff);
  else
    v_ok := (r.requested_by = 'client' and v_staff) or (r.requested_by = 'expert' and r.client_id = auth.uid());
  end if;
  if not v_ok then
    raise exception 'İstek bulunamadı' using errcode = 'no_data_found';
  end if;
  if r.status <> 'pending' then
    raise exception 'Bu istek artık yanıtlanamaz' using errcode = 'check_violation';
  end if;
  if r.expires_at <= now() or r.starts_at <= now() then
    raise exception 'Bu isteğin süresi doldu' using errcode = 'check_violation';
  end if;
  return r;
end $$;

create or replace function public.respond_appointment_request(p_id uuid, p_accept boolean, p_note text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests := internal.lock_request(p_id);
  v_room uuid;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('appt:' || r.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || r.client_id::text));
  if not p_accept then
    update public.appointment_requests
    set status = 'declined', reply_note = left(coalesce(p_note, ''), 1000), decided_at = now() where id = r.id;
    return null;
  end if;
  if internal.appointment_conflict(r.expert_id, r.client_id, r.starts_at, r.duration_min, 0, r.id) then
    raise exception 'Bu saat artık dolu' using errcode = 'exclusion_violation';
  end if;
  v_room := internal.resolve_room(r.workspace_id, r.expert_id, internal.room_needed(r.workspace_id, r.mode, r.onsite),
                                  null, r.starts_at, r.duration_min, null, r.id, r.room_id);
  v_id := internal.insert_appointment(r.workspace_id, r.expert_id, r.client_id, r.starts_at, r.duration_min,
                                      case when r.note <> '' then r.note else p_note end, auth.uid(),
                                      r.mode, r.onsite, v_room);
  update public.appointment_requests
  set status = 'accepted', reply_note = left(coalesce(p_note, ''), 1000), decided_at = now(), appointment_id = v_id
  where id = r.id;
  return v_id;
end $$;

create or replace function public.propose_other_time(p_id uuid, p_starts_at timestamptz, p_note text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.appointment_requests := internal.lock_request(p_id);
  v_room uuid;
  v_id uuid;
begin
  if r.requested_by <> 'client' then
    raise exception 'Bu istek için başka saat önerilemez' using errcode = 'check_violation';
  end if;
  if p_starts_at < now() then
    raise exception 'Geçmiş bir zaman seçilemez' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || r.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || r.client_id::text));
  update public.appointment_requests set status = 'declined', reply_note = left(coalesce(p_note, ''), 1000),
    decided_at = now() where id = r.id;
  if internal.appointment_conflict(r.expert_id, r.client_id, p_starts_at, r.duration_min,
       (internal.ws_setting(r.workspace_id, 'sessions.expert_buffer_minutes', '10', r.expert_id))::text::integer, null) then
    raise exception 'Bu saat dolu' using errcode = 'exclusion_violation';
  end if;
  v_room := internal.resolve_room(r.workspace_id, r.expert_id, internal.room_needed(r.workspace_id, r.mode, r.onsite),
                                  null, p_starts_at, r.duration_min, null, r.id, r.room_id);
  insert into public.appointment_requests (workspace_id, expert_id, client_id, starts_at, duration_min,
                                           requested_by, note, expires_at, replaces_id, mode, onsite, room_id)
  values (r.workspace_id, r.expert_id, r.client_id, p_starts_at, r.duration_min, 'expert',
          left(coalesce(p_note, ''), 1000),
          least(p_starts_at, now() + make_interval(hours =>
            (internal.ws_setting(r.workspace_id, 'booking.request_hours', '24', r.expert_id))::text::integer)), r.id,
          r.mode, r.onsite, v_room)
  returning id into v_id;
  return v_id;
end $$;

-- Görüşme öncesi form: yetkili sekreter de gönderebilir (yanıtları göremez).
create or replace function public.intake_prompt(p_appointment_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.appointments;
  v_mode text;
begin
  select * into a from public.appointments where id = p_appointment_id;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())
                          or internal.secretary_can(a.workspace_id, a.expert_id, 'intake')) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  v_mode := internal.ws_setting(a.workspace_id, 'intake.mode', '"ask"', a.expert_id) #>> '{}';
  return jsonb_build_object(
    'show', v_mode = 'ask' and a.status = 'scheduled' and internal.is_first_appointment(a)
            and not exists (select 1 from public.assignments x where x.appointment_id = a.id),
    'mode', v_mode,
    'items', coalesce((select jsonb_agg(jsonb_build_object('instrumentId', t.instrument_id, 'versionId', t.version_id,
                                                          'name', t.name, 'purpose', t.purpose))
                       from public.intake_items_for(a.workspace_id, a.expert_id) t), '[]'));
end $$;

create or replace function public.send_intake(p_appointment_id uuid, p_version_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null or not (a.expert_id = auth.uid() or internal.has_ws_role(a.workspace_id, internal.manager_roles())
                          or internal.secretary_can(a.workspace_id, a.expert_id, 'intake')) then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  if a.status <> 'scheduled' then
    raise exception 'Bu randevu için form gönderilemez' using errcode = 'check_violation';
  end if;
  if cardinality(coalesce(p_version_ids, '{}')) > 10 then
    raise exception 'En fazla 10 form gönderilebilir' using errcode = 'check_violation';
  end if;
  -- Sekreter yalnız uzmanın kendi listesinden gönderir.
  if internal.acting_as_secretary(a) and exists (
       select 1 from unnest(p_version_ids) v
       where v not in (select t.version_id from public.intake_items_for(a.workspace_id, a.expert_id) t)) then
    raise exception 'Sekreter yalnız uzmanın listesindeki formları gönderebilir' using errcode = 'insufficient_privilege';
  end if;
  return internal.assign_intake(a, p_version_ids, auth.uid());
end $$;

-- ---------------------------------------------------------------------
-- 5) Sekreter ve yönetici ekranları: yalnız güvenli sütunlar
-- ---------------------------------------------------------------------
-- Görüşme öncesi formun durumu: none | pending | done (yanıtlar değil, yalnız durum).
create function internal.intake_state(p_ws uuid, p_client uuid, p_appt uuid default null) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when count(*) = 0 then 'none'
    when bool_and(x.status = 'completed') then 'done'
    else 'pending' end
  from public.assignments x
  where x.workspace_id = p_ws and x.client_id = p_client and x.appointment_id is not null
    and x.status <> 'cancelled' and (p_appt is null or x.appointment_id = p_appt);
$$;

-- Çağıranın bu panodaki rolü: yönetici tüm uzmanlar, sekreter kapsamı.
create function internal.board_covers(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, internal.manager_roles()) or internal.secretary_covers(p_ws, p_expert);
$$;

create function internal.can_see_phone(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.has_ws_role(p_ws, internal.manager_roles()) or internal.secretary_can(p_ws, p_expert, 'phone');
$$;

-- Ekranın açılışı: uzmanlar (süreler, tercih), odalar, yetkiler. Tek çağrı.
create function public.secretary_home(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_manager boolean := internal.has_ws_role(p_workspace_id, internal.manager_roles());
  s public.secretary_scopes;
begin
  if not (v_manager or internal.has_ws_role(p_workspace_id, '{secretary}')) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  select * into s from public.secretary_scopes where workspace_id = p_workspace_id and secretary_id = auth.uid();
  return jsonb_build_object(
    'role', case when v_manager then 'manager' else 'secretary' end,
    'accepted', v_manager or s.confidentiality_at is not null,
    'perms', case when v_manager then '{}'::jsonb else coalesce(s.perms, '{}') end,
    'buffer', (internal.ws_setting(p_workspace_id, 'rooms.buffer_minutes', '10'))::text::integer,
    'experts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.user_id, 'name', p.display_name,
        'durations', to_jsonb(internal.allowed_durations(p_workspace_id, m.user_id)),
        'roomId', rp.room_id, 'onsite', coalesce(rp.online_onsite, true),
        'limits', coalesce(l.perms, '{}')) order by p.display_name)
      from public.workspace_members m
      join public.profiles p on p.id = m.user_id
      left join public.expert_room_prefs rp on rp.workspace_id = m.workspace_id and rp.expert_id = m.user_id
      left join public.expert_secretary_limits l on l.workspace_id = m.workspace_id and l.expert_id = m.user_id
      where m.workspace_id = p_workspace_id and m.status = 'active' and m.role = 'expert'
        and internal.board_covers(p_workspace_id, m.user_id)), '[]'),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'note', r.note, 'hours', r.hours,
                                          'active', r.active) order by r.sort, r.name)
      from public.rooms r where r.workspace_id = p_workspace_id), '[]'));
end $$;

-- Gün ya da hafta: randevular (not yok). Telefon yalnız yetkiyle.
create function public.agenda_board(p_workspace_id uuid, p_from timestamptz, p_to timestamptz)
returns table (id uuid, expert_id uuid, client_id uuid, client_name text, starts_at timestamptz,
               duration_min integer, status public.appointment_status, mode text, onsite boolean,
               room_id uuid, phone text, intake text, created_by_name text, created_at timestamptz,
               updated_by_name text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or internal.has_ws_role(p_workspace_id, '{secretary}')) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_to <= p_from or p_to - p_from > interval '15 days' then
    raise exception 'En çok 15 günlük aralık' using errcode = 'check_violation';
  end if;
  return query
    select a.id, a.expert_id, a.client_id, cp.display_name, a.starts_at, a.duration_min, a.status, a.mode,
           a.onsite, a.room_id,
           case when internal.can_see_phone(a.workspace_id, a.expert_id) then cc.phone end,
           internal.intake_state(a.workspace_id, a.client_id, a.id),
           cb.display_name, a.created_at, ub.display_name, a.updated_at
    from public.appointments a
    join public.profiles cp on cp.id = a.client_id
    left join public.client_contacts cc on cc.workspace_id = a.workspace_id and cc.client_id = a.client_id
    left join public.profiles cb on cb.id = a.created_by
    left join public.profiles ub on ub.id = a.updated_by
    where a.workspace_id = p_workspace_id and a.starts_at >= p_from and a.starts_at < p_to
      and internal.board_covers(a.workspace_id, a.expert_id)
    order by a.starts_at;
end $$;

-- Bekleyen istekler (not yok). Sekreter yalnız istek yetkisi olan uzmanlarınkini görür.
create function public.board_requests(p_workspace_id uuid)
returns table (id uuid, expert_id uuid, client_id uuid, client_name text, starts_at timestamptz,
               duration_min integer, requested_by text, expires_at timestamptz, mode text, room_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or internal.has_ws_role(p_workspace_id, '{secretary}')) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.id, r.expert_id, r.client_id, p.display_name, r.starts_at, r.duration_min, r.requested_by,
           r.expires_at, r.mode, r.room_id
    from public.appointment_requests r join public.profiles p on p.id = r.client_id
    where r.workspace_id = p_workspace_id and r.status = 'pending' and r.expires_at > now() and r.starts_at > now()
      and (internal.has_ws_role(p_workspace_id, internal.manager_roles())
           or internal.secretary_can(p_workspace_id, r.expert_id, 'requests'))
    order by r.starts_at
    limit 100;
end $$;

-- Danışanlar: ad, uzmanları, sıradaki randevu, form durumu, telefon (yetkiyle). Terapi bilgisi yok.
create function public.secretary_clients(p_workspace_id uuid, p_query text default '')
returns table (client_id uuid, name text, experts jsonb, next_at timestamptz, intake text, phone text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_manager boolean := internal.has_ws_role(p_workspace_id, internal.manager_roles());
  q text := lower(btrim(coalesce(p_query, '')));
begin
  if not (v_manager or internal.has_ws_role(p_workspace_id, '{secretary}')) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return query
    with c as (
      select m.user_id, p.display_name, internal.client_experts(p_workspace_id, m.user_id) ex
      from public.workspace_members m join public.profiles p on p.id = m.user_id
      where m.workspace_id = p_workspace_id and m.role = 'client' and m.status = 'active'
    )
    select c.user_id, c.display_name,
           coalesce((select jsonb_agg(jsonb_build_object('id', e, 'name', ep.display_name))
                     from unnest(c.ex) e join public.profiles ep on ep.id = e), '[]'),
           (select min(a.starts_at) from public.appointments a
            where a.workspace_id = p_workspace_id and a.client_id = c.user_id and a.status = 'scheduled'
              and a.starts_at > now() and internal.board_covers(p_workspace_id, a.expert_id)),
           internal.intake_state(p_workspace_id, c.user_id),
           case when v_manager or (internal.secretary_ws_can(p_workspace_id, 'phone')
                                   and (cardinality(c.ex) = 0
                                        or exists (select 1 from unnest(c.ex) e
                                                   where internal.secretary_can(p_workspace_id, e, 'phone'))))
                then (select cc.phone from public.client_contacts cc
                      where cc.workspace_id = p_workspace_id and cc.client_id = c.user_id) end
    from c
    where (v_manager or cardinality(c.ex) = 0
           or exists (select 1 from unnest(c.ex) e where internal.secretary_covers(p_workspace_id, e)))
      and (q = '' or lower(c.display_name) like '%' || q || '%'
           or exists (select 1 from public.client_contacts cc where cc.workspace_id = p_workspace_id
                        and cc.client_id = c.user_id and cc.phone like '%' || q || '%'))
    order by c.display_name
    limit 300;
end $$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function
  public.set_secretary_scope(uuid, uuid, boolean, uuid[], jsonb), public.set_my_secretary_limits(uuid, jsonb),
  public.accept_secretary_terms(uuid),
  public.my_secretaries(uuid), public.set_client_phone(uuid, uuid, text), public.set_my_phone(text),
  public.create_client_invite(uuid), public.save_room(uuid, uuid, text, text, jsonb, boolean, integer),
  public.delete_room(uuid), public.set_expert_room_prefs(uuid, uuid, uuid, boolean),
  public.book_appointment(uuid, uuid, timestamptz, integer, text, uuid, text, uuid, boolean),
  public.set_appointment_place(uuid, text, boolean, uuid),
  public.available_slots(uuid, uuid, integer, date, integer, uuid, boolean, text, boolean),
  public.request_appointment(uuid, uuid, timestamptz, integer, text, text),
  public.secretary_home(uuid), public.agenda_board(uuid, timestamptz, timestamptz), public.board_requests(uuid),
  public.secretary_clients(uuid, text)
from public, anon;
grant execute on function
  public.set_secretary_scope(uuid, uuid, boolean, uuid[], jsonb), public.set_my_secretary_limits(uuid, jsonb),
  public.accept_secretary_terms(uuid),
  public.my_secretaries(uuid), public.set_client_phone(uuid, uuid, text), public.set_my_phone(text),
  public.create_client_invite(uuid), public.save_room(uuid, uuid, text, text, jsonb, boolean, integer),
  public.delete_room(uuid), public.set_expert_room_prefs(uuid, uuid, uuid, boolean),
  public.book_appointment(uuid, uuid, timestamptz, integer, text, uuid, text, uuid, boolean),
  public.set_appointment_place(uuid, text, boolean, uuid),
  public.available_slots(uuid, uuid, integer, date, integer, uuid, boolean, text, boolean),
  public.request_appointment(uuid, uuid, timestamptz, integer, text, text),
  public.secretary_home(uuid), public.agenda_board(uuid, timestamptz, timestamptz), public.board_requests(uuid),
  public.secretary_clients(uuid, text),
  internal.secretary_covers(uuid, uuid), internal.secretary_ws_can(uuid, text),
  internal.secretary_can(uuid, uuid, text), internal.client_experts(uuid, uuid),
  internal.secretary_client_ok(uuid, uuid), internal.can_act_for(uuid, uuid, text),
  internal.valid_perms(jsonb), internal.secretary_perm_keys(), internal.clean_phone(text),
  internal.rooms_enabled(uuid), internal.expert_onsite_default(uuid, uuid),
  internal.normalize_onsite(uuid, uuid, text, boolean), internal.room_needed(uuid, text, boolean),
  internal.room_open(public.rooms, timestamptz, integer),
  internal.room_free(uuid, timestamptz, integer, uuid, uuid),
  internal.pick_room(uuid, uuid, timestamptz, integer, uuid, uuid, uuid),
  internal.resolve_room(uuid, uuid, boolean, uuid, timestamptz, integer, uuid, uuid, uuid),
  internal.ensure_mode(text), internal.acting_as_secretary(public.appointments),
  internal.insert_appointment(uuid, uuid, uuid, timestamptz, integer, text, uuid, text, boolean, uuid),
  internal.intake_state(uuid, uuid, uuid), internal.board_covers(uuid, uuid), internal.can_see_phone(uuid, uuid)
to authenticated, service_role;
