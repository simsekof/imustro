-- =====================================================================
-- Imustro v2 · Çalışma alanları (klinik / tek uzman), üyelik, davet, marka
--
-- İlke: her klinik verisi bir çalışma alanına (workspace) bağlıdır ve bir
-- klinik başka bir kliniğin verisini hiçbir koşulda göremez. Ayrım RLS ile
-- VERİTABANINDA yapılır; uygulama kodundaki bir hata bu sınırı aşamaz.
--
-- Maliyet: tüm klinikler tek veritabanını paylaşır (klinik başına sunucu yok).
-- RLS'in sorgu maliyeti, aşağıdaki indekslerle düşük tutulur.
--
-- Mevcut veri: Aşama 0'daki her şey "platform" çalışma alanına (Imustro)
-- taşınır; ortak içerik (program) kütüphane olarak kalır.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Çalışma alanı ve marka
-- ---------------------------------------------------------------------

-- Marka ayarları serbest metin değil, bilinen alanlar: uygulama bunları
-- güvenle gösterebilir. Ayrıntılı doğrulama ortak pakette (packages/shared/src/tenancy).
create function internal.branding_ok(b jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(b) = 'object'
    and octet_length(b::text) <= 4096
    and not exists (
      select 1 from jsonb_object_keys(b) k
      where k not in ('logo_key', 'primary_color', 'accent_color', 'tagline', 'support_email', 'website')
    )
    and coalesce(b->>'primary_color', '#000000') ~ '^#[0-9a-fA-F]{6}$'
    and coalesce(b->>'accent_color', '#000000') ~ '^#[0-9a-fA-F]{6}$'
    and coalesce(b->>'logo_key', 'x/y') ~ '^[a-z0-9][a-z0-9/_.-]{2,255}$'
    and length(coalesce(b->>'tagline', '')) <= 200
$$;

create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  -- Web randevu sayfası ve davet bağlantısında görünen kısa ad: imustro.app/k/<slug>
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  name       text not null check (length(name) between 1 and 120),
  kind       public.workspace_kind not null,
  status     public.workspace_status not null default 'active',
  branding   jsonb not null default '{}' check (internal.branding_ok(branding)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Tek bir platform çalışma alanı olur.
create unique index workspaces_one_platform on public.workspaces ((true)) where kind = 'platform';
create trigger workspaces_touch before update on public.workspaces
  for each row execute function internal.touch_updated_at();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         public.workspace_role not null,
  status       public.member_status not null default 'active',
  -- Yalnız danışan için: sorumlu uzman. Uzman yalnız kendi danışanlarının klinik verisini görür.
  expert_id    uuid references public.profiles (id) on delete set null,
  joined_at    timestamptz not null default now(),
  primary key (workspace_id, user_id),
  check (expert_id is null or role = 'client'),
  check (expert_id is distinct from user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);
create index workspace_members_expert_idx on public.workspace_members (workspace_id, expert_id)
  where expert_id is not null;

-- Davet kodu: danışan, uzman ya da yönetici, kod/bağlantı ile çalışma alanına katılır.
create table public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- 12 karakter, rastgele (gen_random_uuid'in rastgele kısmından; ek eklenti gerekmez).
  code         text not null unique
                 default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
                 check (code ~ '^[A-Z0-9]{8,16}$'),
  role         public.workspace_role not null check (role <> 'owner'),
  -- Danışan daveti belirli bir uzmana bağlanabilir (uzmanın kişisel bağlantısı).
  expert_id    uuid references public.profiles (id) on delete cascade,
  max_uses     integer check (max_uses > 0),
  uses         integer not null default 0 check (uses >= 0),
  expires_at   timestamptz,
  created_by   uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (expert_id is null or role = 'client'),
  check (max_uses is null or uses <= max_uses)
);
create index workspace_invites_ws_idx on public.workspace_invites (workspace_id);

-- ---------------------------------------------------------------------
-- RLS yardımcıları (security definer: üyelik tablosunu RLS'e takılmadan okur)
-- ---------------------------------------------------------------------
create function internal.ws_role(p_ws uuid) returns public.workspace_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.workspace_members m
  where m.workspace_id = p_ws and m.user_id = (select auth.uid()) and m.status = 'active'
$$;

create function internal.ws_member(p_ws uuid) returns boolean
language sql stable as $$ select internal.ws_role(p_ws) is not null $$;

create function internal.ws_manager(p_ws uuid) returns boolean
language sql stable as $$ select coalesce(internal.ws_role(p_ws) in ('owner', 'admin'), false) $$;

create function internal.ws_clinician(p_ws uuid) returns boolean
language sql stable as $$ select coalesce(internal.ws_role(p_ws) in ('owner', 'admin', 'expert'), false) $$;

do $$
declare f text;
begin
  foreach f in array array['ws_role(uuid)', 'ws_member(uuid)', 'ws_manager(uuid)',
                           'ws_clinician(uuid)'] loop
    execute format('revoke all on function internal.%s from public, anon', f);
    execute format('grant execute on function internal.%s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Üyelik tutarlılığı
-- ---------------------------------------------------------------------
create function internal.check_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.workspace_id <> old.workspace_id or new.user_id <> old.user_id) then
    raise exception 'Üyelik başka kişiye/alana taşınamaz' using errcode = 'check_violation';
  end if;
  if new.expert_id is not null and not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = new.workspace_id and m.user_id = new.expert_id
      and m.status = 'active' and m.role in ('owner', 'admin', 'expert')
  ) then
    raise exception 'Sorumlu uzman bu çalışma alanında aktif bir uzman olmalı' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger workspace_members_check before insert or update on public.workspace_members
  for each row execute function internal.check_member();

-- Klinik yöneticisi adı ve markayı değiştirir; tür, durum ve kısa ad platformdadır.
create function internal.guard_workspace_update() returns trigger
language plpgsql as $$
begin
  if (select auth.uid()) is not null and not internal.is_admin()
     and (to_jsonb(new) - 'name' - 'branding' - 'updated_at') is distinct from (to_jsonb(old) - 'name' - 'branding' - 'updated_at') then
    raise exception 'Klinik yalnız adını ve markasını değiştirebilir' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger workspaces_guard before update on public.workspaces
  for each row execute function internal.guard_workspace_update();

-- ---------------------------------------------------------------------
-- Mevcut veriyi platform çalışma alanına taşıma
-- ---------------------------------------------------------------------
insert into public.workspaces (id, slug, name, kind)
values ('00000000-0000-4000-9000-000000000001', 'imustro', 'Imustro', 'platform');

-- Platform yöneticileri sahip, uzmanlar uzman, kaydı olan danışanlar danışan olur.
insert into public.workspace_members (workspace_id, user_id, role)
select '00000000-0000-4000-9000-000000000001', user_id, 'owner'
from public.user_roles where role = 'admin'
on conflict do nothing;
insert into public.workspace_members (workspace_id, user_id, role)
select '00000000-0000-4000-9000-000000000001', user_id, 'expert'
from public.experts
on conflict do nothing;
insert into public.workspace_members (workspace_id, user_id, role, expert_id)
select distinct on (e.client_id) '00000000-0000-4000-9000-000000000001', e.client_id, 'client', e.expert_id
from public.enrollments e
order by e.client_id, e.created_at desc
on conflict do nothing;

-- Kurumlar (sponsorlar) ve kayıtlar bir çalışma alanına aittir.
alter table public.organizations add column workspace_id uuid references public.workspaces (id) on delete restrict;
update public.organizations set workspace_id = '00000000-0000-4000-9000-000000000001';
alter table public.organizations alter column workspace_id set not null;
create index organizations_ws_idx on public.organizations (workspace_id);

alter table public.enrollments add column workspace_id uuid references public.workspaces (id) on delete restrict;
update public.enrollments set workspace_id = '00000000-0000-4000-9000-000000000001';
alter table public.enrollments alter column workspace_id set not null;
create index enrollments_ws_idx on public.enrollments (workspace_id);
-- Danışanın aynı anda tek sürmekte olan programı olur: artık çalışma alanı başına.
drop index public.enrollments_one_running;
create unique index enrollments_one_running on public.enrollments (workspace_id, client_id)
  where status in ('pending_intake', 'pending_payment', 'active', 'frozen');

-- Program: boş = Imustro ortak kütüphanesi (tüm kliniklere açık), dolu = kliniğe özel.
alter table public.programs add column workspace_id uuid references public.workspaces (id) on delete restrict;
alter table public.programs drop constraint programs_code_key;
alter table public.programs add constraint programs_ws_code_key unique nulls not distinct (workspace_id, code);
create index programs_ws_idx on public.programs (workspace_id) where workspace_id is not null;

-- Fiyat: boş = platform fiyatı, dolu = kliniğin kendi fiyatı.
alter table public.price_lists add column workspace_id uuid references public.workspaces (id) on delete restrict;
create index price_lists_ws_idx on public.price_lists (workspace_id, item_code, valid_from desc)
  where workspace_id is not null;

-- Klinik/uzman kapsamlı ayarlarda kapsam kimliği bir uuid'dir.
alter table public.settings add constraint settings_scope_ref_uuid check (
  scope not in ('workspace', 'expert')
  or scope_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
);

-- Oturumdaki kişi bu danışanın klinik verisini görebilir mi?
-- Klinik yöneticisi: evet. Uzman: danışanın sorumlu uzmanıysa ya da programındaki uzmansa.
create function internal.can_care_for(p_ws uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.ws_manager(p_ws)
    or (internal.ws_clinician(p_ws) and (
      exists (select 1 from public.workspace_members m
              where m.workspace_id = p_ws and m.user_id = p_client and m.role = 'client'
                and m.status = 'active' and m.expert_id = (select auth.uid()))
      or exists (select 1 from public.enrollments e
                 where e.workspace_id = p_ws and e.client_id = p_client
                   and e.expert_id = (select auth.uid()))
    ))
$$;

revoke all on function internal.can_care_for(uuid, uuid) from public, anon;
grant execute on function internal.can_care_for(uuid, uuid) to authenticated, service_role;

-- Kayıt tutarlılığı: uzman ve danışan o çalışma alanının üyesi, program kütüphaneden ya da o alandan.
create function internal.check_enrollment_tenancy() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_prog_ws uuid;
begin
  if tg_op = 'UPDATE' and (new.workspace_id <> old.workspace_id or new.client_id <> old.client_id) then
    raise exception 'Kayıt başka çalışma alanına/danışana taşınamaz' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.workspace_members
                 where workspace_id = new.workspace_id and user_id = new.client_id
                   and role = 'client' and status = 'active') then
    raise exception 'Danışan bu çalışma alanının üyesi değil' using errcode = 'check_violation';
  end if;
  if new.expert_id is not null and not exists (
    select 1 from public.workspace_members
    where workspace_id = new.workspace_id and user_id = new.expert_id
      and role in ('owner', 'admin', 'expert') and status = 'active') then
    raise exception 'Uzman bu çalışma alanının üyesi değil' using errcode = 'check_violation';
  end if;
  select p.workspace_id into v_prog_ws
  from public.program_versions v join public.programs p on p.id = v.program_id
  where v.id = new.program_version_id;
  if v_prog_ws is not null and v_prog_ws <> new.workspace_id then
    raise exception 'Program başka bir çalışma alanına ait' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger enrollments_tenancy_check before insert or update on public.enrollments
  for each row execute function internal.check_enrollment_tenancy();

-- ---------------------------------------------------------------------
-- İçerik yetkileri: kütüphane platformda, kliniğe özel içerik klinik yöneticisinde
-- ---------------------------------------------------------------------
create function internal.can_author_program(p_program uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.programs p
    where p.id = p_program
      and case when p.workspace_id is null then internal.is_admin()
               else internal.ws_manager(p.workspace_id) end
  )
$$;

create function internal.can_author_version(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.program_versions v
    where v.id = p_version and internal.can_author_program(v.program_id)
  )
$$;

-- Okuma: yayındaki kütüphane herkese, kliniğe özel içerik o kliniğin üyelerine,
-- taslak yalnız yazabilene.
create or replace function internal.version_is_readable(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.program_versions v join public.programs p on p.id = v.program_id
    where v.id = p_version and (
      (v.status <> 'draft' and (p.workspace_id is null or internal.ws_member(p.workspace_id)))
      or internal.can_author_program(p.id)
      or internal.is_admin()
    )
  )
$$;

do $$
declare f text;
begin
  foreach f in array array['can_author_program(uuid)', 'can_author_version(uuid)', 'version_is_readable(uuid)'] loop
    execute format('revoke all on function internal.%s from public, anon', f);
    execute format('grant execute on function internal.%s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Sürüm içeriğini kopyalama (yeni sürüm açma ve kütüphaneden kliniğe kopyalama ortak kullanır)
-- ---------------------------------------------------------------------
create function internal.copy_version_content(p_src uuid, p_dst uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  drop table if exists pg_temp._map;
  create temp table _map (old_id uuid primary key, new_id uuid not null) on commit drop;

  insert into _map select id, gen_random_uuid() from public.modules where program_version_id = p_src;
  insert into _map select id, gen_random_uuid() from public.weeks   where program_version_id = p_src;
  insert into _map select id, gen_random_uuid() from public.days    where program_version_id = p_src;
  insert into _map select id, gen_random_uuid() from public.pages   where program_version_id = p_src;

  insert into public.modules (id, program_version_id, position, code, title)
  select m.new_id, p_dst, x.position, x.code, x.title
  from public.modules x join _map m on m.old_id = x.id where x.program_version_id = p_src;

  insert into public.weeks (id, program_version_id, module_id, position, title)
  select m.new_id, p_dst, p.new_id, x.position, x.title
  from public.weeks x join _map m on m.old_id = x.id join _map p on p.old_id = x.module_id
  where x.program_version_id = p_src;

  insert into public.days (id, program_version_id, week_id, position, offset_days, title)
  select m.new_id, p_dst, p.new_id, x.position, x.offset_days, x.title
  from public.days x join _map m on m.old_id = x.id join _map p on p.old_id = x.week_id
  where x.program_version_id = p_src;

  insert into public.pages (id, program_version_id, week_id, day_id, position, title, required, hidden_by_default)
  select m.new_id, p_dst, w.new_id, d.new_id, x.position, x.title, x.required, x.hidden_by_default
  from public.pages x join _map m on m.old_id = x.id join _map w on w.old_id = x.week_id
  left join _map d on d.old_id = x.day_id
  where x.program_version_id = p_src;

  insert into public.blocks (program_version_id, page_id, position, type, props)
  select p_dst, p.new_id, x.position, x.type, x.props
  from public.blocks x join _map p on p.old_id = x.page_id where x.program_version_id = p_src;

  -- Kurallardaki sayfa/modül kimlikleri yeni sürümünkilerle değiştirilir.
  insert into public.rules (program_version_id, name, enabled, priority, trigger_event, trigger_ref, condition, actions)
  select p_dst, r.name, r.enabled, r.priority, r.trigger_event, r.trigger_ref, r.condition,
    coalesce((
      select jsonb_agg(
        case
          when a ? 'pageId' then jsonb_set(a, '{pageId}', to_jsonb(coalesce(
            (select new_id from _map where old_id = (a->>'pageId')::uuid), (a->>'pageId')::uuid)))
          when a ? 'moduleId' then jsonb_set(a, '{moduleId}', to_jsonb(coalesce(
            (select new_id from _map where old_id = (a->>'moduleId')::uuid), (a->>'moduleId')::uuid)))
          else a
        end order by ord)
      from jsonb_array_elements(r.actions) with ordinality as e(a, ord)
    ), r.actions)
  from public.rules r where r.program_version_id = p_src;
end $$;
revoke all on function internal.copy_version_content(uuid, uuid) from public, anon, authenticated;

-- Yeni taslak sürüm: aynı programda, mevcut bir sürümün derin kopyası.
create or replace function public.clone_program_version(source_version_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src public.program_versions;
  v_new uuid;
begin
  -- security definer içinde current_user sahibi gösterir; kimlik JWT'den okunur.
  -- Oturumsuz çağrı (service_role / migration) serbest; oturumlu çağrı içeriği yazabilen kişi olmalı.
  if (select auth.uid()) is not null and not internal.can_author_version(source_version_id) then
    raise exception 'Yetkisiz' using errcode = 'insufficient_privilege';
  end if;
  select * into v_src from public.program_versions where id = source_version_id;
  if not found then raise exception 'Sürüm bulunamadı'; end if;

  insert into public.program_versions (program_id, version)
  select v_src.program_id, max(version) + 1 from public.program_versions where program_id = v_src.program_id
  returning id into v_new;
  perform internal.copy_version_content(v_src.id, v_new);
  return v_new;
end $$;

-- Kütüphaneden (ya da kliniğin kendi programından) kliniğe özel, düzenlenebilir kopya.
-- Yeni program, taslak sürüm 1 ile açılır; döner: yeni sürümün kimliği.
create function public.copy_program_to_workspace(source_version_id uuid, target_workspace_id uuid, new_code text, new_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_program uuid;
  v_new uuid;
begin
  if (select auth.uid()) is not null and not internal.ws_manager(target_workspace_id) then
    raise exception 'Yetkisiz' using errcode = 'insufficient_privilege';
  end if;
  if (select auth.uid()) is not null and not internal.version_is_readable(source_version_id) then
    raise exception 'Kaynak program görülemiyor' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.program_versions where id = source_version_id) then
    raise exception 'Sürüm bulunamadı';
  end if;
  insert into public.programs (workspace_id, code, name)
  values (target_workspace_id, new_code, new_name) returning id into v_program;
  insert into public.program_versions (program_id, version) values (v_program, 1) returning id into v_new;
  perform internal.copy_version_content(source_version_id, v_new);
  return v_new;
end $$;
revoke all on function public.copy_program_to_workspace(uuid, uuid, text, text) from public, anon;
grant execute on function public.copy_program_to_workspace(uuid, uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Uygulama fonksiyonları (API'den çağrılır)
-- ---------------------------------------------------------------------

-- Giriş yapmamış kişi de kliniğin adını ve markasını görür (randevu sayfası, davet ekranı).
-- Yalnız bu alanlar döner; üye, danışan ya da içerik bilgisi dönmez.
create function public.workspace_public(p_slug text)
returns table (id uuid, slug text, name text, kind public.workspace_kind, branding jsonb)
language sql stable security definer set search_path = '' as $$
  select w.id, w.slug, w.name, w.kind, w.branding
  from public.workspaces w
  where w.slug = p_slug and w.status = 'active'
$$;
revoke all on function public.workspace_public(text) from public;
grant execute on function public.workspace_public(text) to anon, authenticated, service_role;

-- Yeni klinik / tek uzman alanı: şimdilik platform yöneticisi açar
-- (kendi kendine kayıt + abonelik, ödeme aşamasında eklenecek).
create function public.create_workspace(p_slug text, p_name text, p_kind public.workspace_kind, p_owner uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if (select auth.uid()) is not null and not internal.is_admin() then
    raise exception 'Yetkisiz' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'platform' then
    raise exception 'Platform alanı yalnız bir tanedir' using errcode = 'check_violation';
  end if;
  insert into public.workspaces (slug, name, kind) values (p_slug, p_name, p_kind) returning id into v_id;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, p_owner, 'owner');
  return v_id;
end $$;
revoke all on function public.create_workspace(text, text, public.workspace_kind, uuid) from public, anon;
grant execute on function public.create_workspace(text, text, public.workspace_kind, uuid) to authenticated, service_role;

-- Davet koduyla katılma. Zaten üye olan kişinin rolü değişmez (kod ile yetki yükseltilemez).
create function public.join_workspace(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.workspace_invites;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select * into v_inv from public.workspace_invites where code = upper(trim(p_code)) for update;
  if not found
     or (v_inv.expires_at is not null and v_inv.expires_at <= now())
     or (v_inv.max_uses is not null and v_inv.uses >= v_inv.max_uses)
     or not exists (select 1 from public.workspaces where id = v_inv.workspace_id and status = 'active') then
    raise exception 'Davet kodu geçersiz ya da süresi dolmuş' using errcode = 'check_violation';
  end if;
  insert into public.workspace_members (workspace_id, user_id, role, expert_id)
  values (v_inv.workspace_id, v_uid, v_inv.role, v_inv.expert_id)
  on conflict (workspace_id, user_id) do nothing;
  if found then
    update public.workspace_invites set uses = uses + 1 where id = v_inv.id;
  end if;
  return v_inv.workspace_id;
end $$;
revoke all on function public.join_workspace(text) from public, anon;
grant execute on function public.join_workspace(text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- RLS: yeni tablolar
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['workspaces', 'workspace_members', 'workspace_invites'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    -- Platform yöneticisi alanları kurar ve destek verir (klinik verisini değil, yapıyı görür).
    execute format('create policy admin_all on public.%I for all to authenticated
                      using (internal.is_admin()) with check (internal.is_admin())', t);
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s
                      for each row execute function internal.audit()', t);
  end loop;
end $$;

create policy member_read on public.workspaces for select to authenticated
  using (internal.ws_member(id));
create policy manager_update on public.workspaces for update to authenticated
  using (internal.ws_manager(id)) with check (internal.ws_manager(id));

-- Üyeler: kişi kendini; yönetici herkesi; üyeler klinik personelini; uzman kendi danışanlarını görür.
create policy visible_read on public.workspace_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or internal.ws_manager(workspace_id)
    or (role <> 'client' and internal.ws_member(workspace_id))
    or expert_id = (select auth.uid())
  );
-- Klinik yöneticisi üye ekler/çıkarır; sahiplik yalnız platformdan değişir.
create policy manager_write on public.workspace_members for all to authenticated
  using (internal.ws_manager(workspace_id) and role <> 'owner')
  with check (internal.ws_manager(workspace_id) and role <> 'owner');

-- Davetler: yönetici her rol için; uzman yalnız kendine bağlı danışan daveti oluşturur.
create policy manager_all on public.workspace_invites for all to authenticated
  using (internal.ws_manager(workspace_id)) with check (internal.ws_manager(workspace_id));
create policy expert_own on public.workspace_invites for all to authenticated
  using (created_by = (select auth.uid()) and internal.ws_clinician(workspace_id))
  with check (
    created_by = (select auth.uid()) and internal.ws_clinician(workspace_id)
    and role = 'client' and expert_id = (select auth.uid())
  );

-- ---------------------------------------------------------------------
-- RLS: mevcut tabloların çalışma alanına göre yeniden düzenlenmesi
-- ---------------------------------------------------------------------

-- Profil: aynı alandaki personeli herkes, danışanı yalnız bakımını üstlenen görür.
create or replace function internal.expert_sees_client(p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.user_id = p_client and m.status = 'active'
      and (
        (m.role <> 'client' and internal.ws_member(m.workspace_id))
        or (m.role = 'client' and internal.can_care_for(m.workspace_id, p_client))
      )
  );
$$;

-- Programlar
drop policy admin_write on public.programs;
drop policy public_read on public.programs;
create policy visible_read on public.programs for select to authenticated
  using (workspace_id is null or internal.ws_member(workspace_id));
create policy author_write on public.programs for all to authenticated
  using (case when workspace_id is null then internal.is_admin() else internal.ws_manager(workspace_id) end)
  with check (case when workspace_id is null then internal.is_admin() else internal.ws_manager(workspace_id) end);

drop policy admin_write on public.program_versions;
drop policy public_read on public.program_versions;
create policy visible_read on public.program_versions for select to authenticated
  using (internal.version_is_readable(id));
create policy author_write on public.program_versions for all to authenticated
  using (internal.can_author_program(program_id)) with check (internal.can_author_program(program_id));

do $$
declare t text;
begin
  foreach t in array array['modules', 'weeks', 'days', 'pages', 'blocks', 'rules'] loop
    execute format('drop policy admin_write on public.%I', t);
    execute format('create policy author_write on public.%I for all to authenticated
                      using (internal.can_author_version(program_version_id))
                      with check (internal.can_author_version(program_version_id))', t);
  end loop;
end $$;

-- Ayarlar: genel/seans türü/program/proje herkese açık; klinik ayarı üyelerine; uzman ayarı kendisine.
drop policy admin_write on public.settings;
drop policy public_read on public.settings;
create policy scoped_read on public.settings for select to authenticated
  using (case scope
    when 'workspace' then internal.ws_member(scope_ref::uuid)
    when 'expert' then scope_ref = (select auth.uid())::text
    else true end);
create policy scoped_write on public.settings for all to authenticated
  using (case scope
    when 'workspace' then internal.ws_manager(scope_ref::uuid)
    when 'expert' then scope_ref = (select auth.uid())::text
    else internal.is_admin() end)
  with check (case scope
    when 'workspace' then internal.ws_manager(scope_ref::uuid)
    when 'expert' then scope_ref = (select auth.uid())::text
    else internal.is_admin() end);

-- Fiyatlar: platform fiyatı herkese, kliniğin fiyatı o kliniğin üyelerine.
drop policy admin_write on public.price_lists;
drop policy public_read on public.price_lists;
create policy scoped_read on public.price_lists for select to authenticated
  using (workspace_id is null or internal.ws_member(workspace_id));
create policy scoped_write on public.price_lists for all to authenticated
  using (case when workspace_id is null then internal.is_admin() else internal.ws_manager(workspace_id) end)
  with check (case when workspace_id is null then internal.is_admin() else internal.ws_manager(workspace_id) end);

-- Kayıt ve ilerleme (klinik veri): platform yöneticisinin genel okuma yetkisi KALDIRILIR.
-- KVKK: klinik veri sorumlusu, Imustro veri işleyendir; platform personeli klinik
-- verisini yalnız o alanın üyesiyse görür (platform alanında sahip olarak).
create or replace function internal.can_read_enrollment(p_enrollment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e
    where e.id = p_enrollment
      and (e.client_id = (select auth.uid()) or e.expert_id = (select auth.uid())
           or internal.ws_manager(e.workspace_id))
  );
$$;
create function internal.can_manage_enrollment(p_enrollment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e
                 where e.id = p_enrollment and internal.ws_manager(e.workspace_id));
$$;
revoke all on function internal.can_manage_enrollment(uuid) from public, anon;
grant execute on function internal.can_manage_enrollment(uuid) to authenticated, service_role;

drop policy admin_read on public.enrollments;
drop policy admin_write on public.enrollments;
drop policy participant_read on public.enrollments;
create policy participant_read on public.enrollments for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid())
         or internal.ws_manager(workspace_id));
create policy manager_write on public.enrollments for all to authenticated
  using (internal.ws_manager(workspace_id)) with check (internal.ws_manager(workspace_id));

drop policy admin_read on public.enrollment_weeks;
drop policy admin_write on public.enrollment_weeks;
create policy manager_write on public.enrollment_weeks for all to authenticated
  using (internal.can_manage_enrollment(enrollment_id))
  with check (internal.can_manage_enrollment(enrollment_id));

drop policy admin_read on public.journey_events;
