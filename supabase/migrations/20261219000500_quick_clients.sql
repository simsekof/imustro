-- =====================================================================
-- Danışanı ad ve telefonla kaydetme + kişiye özel davet
--
-- 1) Uzman, yönetici ya da yetkili sekreter danışanı ad ve telefonla kaydeder ve
--    hemen randevu verebilir. Danışanın hesabı yoktur: giriş yapamayan bir kayıt
--    açılır (placeholder_clients). Uygulamayı hiç kullanmazsa kayıt olarak kalır.
-- 2) Kişiye özel davet kodu WhatsApp ile gönderilir (wa.me; SMS ücreti yok).
--    Danışan kodu girince kaydı, randevuları ve bütün bilgileri kendi hesabına geçer;
--    geçici kayıt silinir.
-- 3) Uzman–danışan bağı randevu ya da program olmadan da kurulabilir (client_links).
-- 4) Sekreterin telefonla araması yalnız telefonu görebildiği danışanlarda çalışır.
-- 5) Sekreterin "uygun saatleri düzenle" yetkisi varsayılan kapalı.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Uzman–danışan bağı
-- ---------------------------------------------------------------------
create table public.client_links (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  expert_id    uuid not null references public.profiles (id) on delete cascade,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (workspace_id, client_id, expert_id)
);
create index client_links_expert_idx on public.client_links (expert_id);
alter table public.client_links enable row level security;
create policy staff_read on public.client_links for select to authenticated
  using (expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
grant select on public.client_links to authenticated;
grant all on public.client_links to service_role;

create or replace function internal.my_clients() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct c), '{}') from (
    select client_id as c from public.enrollments where expert_id = (select auth.uid())
    union
    select client_id from public.assignments where expert_id = (select auth.uid())
    union
    select client_id from public.client_links where expert_id = (select auth.uid())
    except
    select t.client_id from public.client_transfers t
    where t.from_expert = (select auth.uid())
      and not exists (select 1 from public.client_transfers b
                      where b.client_id = t.client_id and b.workspace_id = t.workspace_id
                        and b.to_expert = t.from_expert and b.created_at > t.created_at)
  ) x;
$$;

create or replace function internal.client_experts(p_ws uuid, p_client uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select e.expert_id x from public.enrollments e where e.workspace_id = p_ws and e.client_id = p_client
    union select a.expert_id from public.assignments a where a.workspace_id = p_ws and a.client_id = p_client
    union select a.expert_id from public.appointments a where a.workspace_id = p_ws and a.client_id = p_client
    union select l.expert_id from public.client_links l where l.workspace_id = p_ws and l.client_id = p_client
  ) t where x is not null;
$$;

-- Devirde bağ da yeni uzmana geçer.
create function internal.transfer_links() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.client_links l where l.workspace_id = new.workspace_id
             and l.client_id = new.client_id and l.expert_id = new.from_expert) then
    delete from public.client_links
    where workspace_id = new.workspace_id and client_id = new.client_id and expert_id = new.from_expert;
    insert into public.client_links (workspace_id, client_id, expert_id, created_by)
    values (new.workspace_id, new.client_id, new.to_expert, new.created_by)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger client_transfers_links after insert on public.client_transfers
  for each row execute function internal.transfer_links();

-- ---------------------------------------------------------------------
-- Hesapsız danışan kaydı ve kişiye özel davet
-- ---------------------------------------------------------------------
create table public.placeholder_clients (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index placeholder_clients_ws_idx on public.placeholder_clients (workspace_id);
alter table public.placeholder_clients enable row level security;
create policy staff_read on public.placeholder_clients for select to authenticated
  using (internal.is_my_client(workspace_id, user_id)
         or internal.secretary_client_ok(workspace_id, user_id));
grant select on public.placeholder_clients to authenticated;
grant all on public.placeholder_clients to service_role;

create table public.client_claims (
  code           text primary key default internal.random_code(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  placeholder_id uuid not null references public.placeholder_clients (user_id) on delete cascade,
  expires_at     timestamptz not null,
  used_at        timestamptz,
  used_by        uuid references public.profiles (id) on delete set null,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index client_claims_ph_idx on public.client_claims (placeholder_id);
alter table public.client_claims enable row level security;
grant all on public.client_claims to service_role;

-- Davet metni ve kod (açık kod varsa o, yoksa yeni). Telefon yalnız görebilene döner.
create function internal.claim_message(p_ws uuid, p_client uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_text text;
  v_days integer := least(90, greatest(1, (internal.ws_setting(p_ws, 'clients.invite_days', '30'))::text::integer));
begin
  select c.code into v_code from public.client_claims c
  where c.placeholder_id = p_client and c.used_at is null and c.expires_at > now() + interval '1 day'
  order by c.created_at desc limit 1;
  if v_code is null then
    insert into public.client_claims (workspace_id, placeholder_id, expires_at, created_by)
    values (p_ws, p_client, now() + make_interval(days => v_days), auth.uid())
    returning code into v_code;
  end if;
  v_text := (internal.ws_setting(p_ws, 'clients.invite_template',
               to_jsonb('Merhaba {ad}, {klinik} sizi uygulamaya davet ediyor. Uygulamayı açıp "Davet kodum var" adımında bu kodu girin: {kod}'::text))) #>> '{}';
  v_text := replace(v_text, '{ad}', coalesce(split_part((select display_name from public.profiles where id = p_client), ' ', 1), ''));
  v_text := replace(v_text, '{klinik}', coalesce((select coalesce(b.display_name, w.name) from public.workspaces w
                                                   left join public.workspace_branding b on b.workspace_id = w.id
                                                   where w.id = p_ws), ''));
  v_text := replace(v_text, '{kod}', v_code);
  return jsonb_build_object('code', v_code, 'text', left(v_text, 1000),
    'phone', case when internal.has_ws_role(p_ws, internal.staff_roles())
                    or internal.secretary_ws_can(p_ws, 'phone')
                  then (select cc.phone from public.client_contacts cc
                        where cc.workspace_id = p_ws and cc.client_id = p_client) end);
end $$;

-- Supabase Auth, SQL'le eklenen satırda boş (NULL) metin alanlarını okuyamaz:
-- gerçek ortamda var olan alanlar boş metinle doldurulur (test ortamında yoktur).
create function internal.fill_auth_defaults(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c text;
begin
  for c in select column_name from information_schema.columns
           where table_schema = 'auth' and table_name = 'users'
             and column_name in ('confirmation_token', 'recovery_token', 'email_change_token_new',
                                 'email_change_token_current', 'email_change', 'phone_change',
                                 'phone_change_token', 'reauthentication_token') loop
    execute format('update auth.users set %I = coalesce(%I, '''') where id = $1', c, c) using p_id;
  end loop;
  for c in select column_name from information_schema.columns
           where table_schema = 'auth' and table_name = 'users' and column_name in ('aud', 'role') loop
    execute format('update auth.users set %I = coalesce(%I, ''authenticated'') where id = $1', c, c) using p_id;
  end loop;
  for c in select column_name from information_schema.columns
           where table_schema = 'auth' and table_name = 'users' and column_name in ('created_at', 'updated_at') loop
    execute format('update auth.users set %I = coalesce(%I, now()) where id = $1', c, c) using p_id;
  end loop;
end $$;
revoke all on function internal.fill_auth_defaults(uuid) from public;

-- Ad ve telefonla kayıt. Döner: { client_id, code, text, phone }.
create function public.quick_add_client(p_workspace_id uuid, p_name text, p_phone text,
                                        p_expert_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := internal.clean_phone(p_phone);
  v_staff boolean := internal.has_ws_role(p_workspace_id, internal.staff_roles());
  v_manager boolean := internal.has_ws_role(p_workspace_id, internal.manager_roles());
  v_expert uuid := p_expert_id;
  v_id uuid := gen_random_uuid();
begin
  if v_expert is null and v_staff and not v_manager then v_expert := auth.uid(); end if;
  if not (v_manager
          or (v_staff and v_expert = auth.uid())
          or (internal.secretary_ws_can(p_workspace_id, 'clients')
              and (v_expert is null or internal.secretary_covers(p_workspace_id, v_expert)))) then
    raise exception 'Yeni danışan ekleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if v_expert is not null and not internal.is_member_as(p_workspace_id, v_expert, internal.staff_roles()) then
    raise exception 'Uzman bu klinikte çalışmıyor' using errcode = 'check_violation';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Ad soyad yazın' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.client_contacts cc
             join public.workspace_members m on m.workspace_id = cc.workspace_id and m.user_id = cc.client_id
                                            and m.role = 'client' and m.status = 'active'
             where cc.workspace_id = p_workspace_id
               and regexp_replace(cc.phone, '\D', '', 'g') = regexp_replace(v_phone, '\D', '', 'g')) then
    raise exception 'Bu telefonla kayıtlı bir danışan var' using errcode = 'unique_violation';
  end if;

  -- Giriş yapamayan hesap: e-posta ve şifre yok, kalıcı olarak engelli.
  insert into auth.users (id, raw_user_meta_data, banned_until)
  values (v_id, jsonb_build_object('display_name', v_name, 'placeholder', true), 'infinity');
  perform internal.fill_auth_defaults(v_id);
  update public.profiles set display_name = v_name where id = v_id;
  insert into public.placeholder_clients (user_id, workspace_id, created_by) values (v_id, p_workspace_id, auth.uid());
  insert into public.workspace_members (workspace_id, user_id, role) values (p_workspace_id, v_id, 'client');
  insert into public.client_contacts (workspace_id, client_id, phone, updated_by)
  values (p_workspace_id, v_id, v_phone, auth.uid());
  if v_expert is not null then
    insert into public.client_links (workspace_id, client_id, expert_id, created_by)
    values (p_workspace_id, v_id, v_expert, auth.uid());
  end if;
  return internal.claim_message(p_workspace_id, v_id) || jsonb_build_object('client_id', v_id);
end $$;

-- Davet metni (yeniden gönderme). Yalnız henüz katılmamış danışan için.
create function public.client_invite_message(p_workspace_id uuid, p_client_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.placeholder_clients where user_id = p_client_id and workspace_id = p_workspace_id) then
    raise exception 'Danışan uygulamaya zaten katılmış' using errcode = 'check_violation';
  end if;
  if not (internal.is_my_client(p_workspace_id, p_client_id)
          or (internal.secretary_ws_can(p_workspace_id, 'clients')
              and internal.secretary_client_ok(p_workspace_id, p_client_id))) then
    raise exception 'Yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return internal.claim_message(p_workspace_id, p_client_id);
end $$;

-- Hesapsız kaydın her şeyini gerçek hesaba taşır, sonra geçici hesabı siler.
create function internal.merge_placeholder(p_from uuid, p_to uuid, p_ws uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  insert into public.workspace_members (workspace_id, user_id, role)
  values (p_ws, p_to, 'client') on conflict (workspace_id, user_id, role) do nothing;
  -- Telefon: gerçek hesabın numarası varsa o kalır.
  if exists (select 1 from public.client_contacts where workspace_id = p_ws and client_id = p_to) then
    delete from public.client_contacts where client_id = p_from;
  end if;
  insert into public.client_links (workspace_id, client_id, expert_id, created_by, created_at)
  select workspace_id, p_to, expert_id, created_by, created_at from public.client_links where client_id = p_from
  on conflict do nothing;
  delete from public.client_links where client_id = p_from;
  for r in select c.table_name from information_schema.columns c
           join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
           where c.table_schema = 'public' and c.column_name = 'client_id' and t.table_type = 'BASE TABLE'
             and c.table_name not in ('client_links', 'client_claims') loop
    execute format('update public.%I set client_id = $1 where client_id = $2', r.table_name) using p_to, p_from;
  end loop;
  delete from public.workspace_members where user_id = p_from;
  delete from auth.users where id = p_from;
exception when unique_violation then
  raise exception 'Bu klinikte zaten süren bir programın var; kliniğinle görüş' using errcode = 'check_violation';
end $$;

-- Davet kodunun ne olduğu: kişiye özel davette danışanın adı da döner (kod tahmin edilemez).
create or replace function public.check_invite(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_code text := upper(trim(p_code));
  v jsonb;
begin
  select jsonb_build_object('type', 'member', 'workspace', coalesce(b.display_name, w.name),
                            'kind', w.kind, 'role', 'client', 'claim', true,
                            'name', (select display_name from public.profiles where id = c.placeholder_id))
    into v
  from public.client_claims c
  join public.workspaces w on w.id = c.workspace_id and w.status = 'active'
  left join public.workspace_branding b on b.workspace_id = w.id
  where c.code = v_code and c.used_at is null and c.expires_at > now();
  if v is not null then return v; end if;
  select jsonb_build_object('type', 'member', 'workspace', coalesce(b.display_name, w.name),
                            'kind', w.kind, 'role', i.role)
    into v
  from public.workspace_invites i
  join public.workspaces w on w.id = i.workspace_id and w.status = 'active'
  left join public.workspace_branding b on b.workspace_id = w.id
  where i.code = v_code
    and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses);
  if v is not null then return v; end if;
  select jsonb_build_object('type', 'org', 'kind', o.kind, 'name', o.name,
                            'role', case o.kind when 'solo' then 'expert' else 'owner' end)
    into v
  from public.org_invites o
  where o.code = v_code and o.used_at is null and o.expires_at > now();
  return v;  -- null = geçersiz
end $$;

create or replace function public.redeem_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.workspace_invites;
  v_claim public.client_claims;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select * into v_claim from public.client_claims where code = upper(trim(p_code)) for update;
  if found then
    if v_claim.used_at is not null or v_claim.expires_at <= now()
       or not exists (select 1 from public.workspaces where id = v_claim.workspace_id and status = 'active') then
      raise exception 'Davet kodu geçersiz ya da süresi dolmuş' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.placeholder_clients where user_id = v_uid) then
      raise exception 'Davet kodu geçersiz' using errcode = 'check_violation';
    end if;
    update public.client_claims set used_at = now(), used_by = v_uid where code = v_claim.code;
    perform internal.merge_placeholder(v_claim.placeholder_id, v_uid, v_claim.workspace_id);
    return v_claim.workspace_id;
  end if;
  select * into v_inv from public.workspace_invites where code = upper(trim(p_code)) for update;
  if not found
     or (v_inv.expires_at is not null and v_inv.expires_at <= now())
     or (v_inv.max_uses is not null and v_inv.uses >= v_inv.max_uses)
     or not exists (select 1 from public.workspaces where id = v_inv.workspace_id and status = 'active') then
    raise exception 'Davet kodu geçersiz ya da süresi dolmuş' using errcode = 'check_violation';
  end if;
  if v_inv.role = 'expert' and not exists (select 1 from public.experts where user_id = v_uid) then
    raise exception 'Önce uzman profili oluşturulmalı' using errcode = 'check_violation';
  end if;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_inv.workspace_id, v_uid, v_inv.role)
  on conflict (workspace_id, user_id, role) do nothing;
  if found then
    update public.workspace_invites set uses = uses + 1 where id = v_inv.id;
  end if;
  return v_inv.workspace_id;
end $$;

-- ---------------------------------------------------------------------
-- Sekreter: telefonla arama yalnız görünen telefonda; "uygun saatler" varsayılan kapalı
-- ---------------------------------------------------------------------
create or replace function internal.secretary_perm_default(p_perm text) returns boolean
language sql immutable as $$ select p_perm not in ('payments', 'availability') $$;

create or replace function public.secretary_clients(p_workspace_id uuid, p_query text default '')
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
    ), v as (
      select c.user_id, c.display_name, c.ex,
             case when v_manager or (internal.secretary_ws_can(p_workspace_id, 'phone')
                                     and (cardinality(c.ex) = 0
                                          or exists (select 1 from unnest(c.ex) e
                                                     where internal.secretary_can(p_workspace_id, e, 'phone'))))
                  then (select cc.phone from public.client_contacts cc
                        where cc.workspace_id = p_workspace_id and cc.client_id = c.user_id) end ph
      from c
      where v_manager or cardinality(c.ex) = 0
            or exists (select 1 from unnest(c.ex) e where internal.secretary_covers(p_workspace_id, e))
    )
    select v.user_id, v.display_name,
           coalesce((select jsonb_agg(jsonb_build_object('id', e, 'name', ep.display_name))
                     from unnest(v.ex) e join public.profiles ep on ep.id = e), '[]'),
           (select min(a.starts_at) from public.appointments a
            where a.workspace_id = p_workspace_id and a.client_id = v.user_id and a.status = 'scheduled'
              and a.starts_at > now() and internal.board_covers(p_workspace_id, a.expert_id)),
           internal.intake_state(p_workspace_id, v.user_id),
           v.ph
    from v
    -- Telefonla arama yalnız telefonu görülebilen danışanda eşleşir (numara sızmaz).
    where q = '' or lower(v.display_name) like '%' || q || '%'
          or (v.ph is not null and regexp_replace(v.ph, '\D', '', 'g') like '%' || regexp_replace(q, '\D', '', 'g') || '%'
              and regexp_replace(q, '\D', '', 'g') <> '')
    order by v.display_name
    limit 300;
end $$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function public.quick_add_client(uuid, text, text, uuid),
  public.client_invite_message(uuid, uuid) from public, anon;
grant execute on function public.quick_add_client(uuid, text, text, uuid),
  public.client_invite_message(uuid, uuid) to authenticated, service_role;
revoke all on function internal.claim_message(uuid, uuid), internal.merge_placeholder(uuid, uuid, uuid),
  internal.transfer_links() from public;
