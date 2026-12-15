-- =====================================================================
-- Kurum / tek uzman daveti ve davet bağlantısıyla kayıt
--
-- Platform, yeni bir kliniği (içinde birçok uzman) ya da tek çalışan bir
-- uzmanı tek kullanımlık kodla davet eder. Kodu kullanan kişi çalışma
-- alanını kendisi açar ve sahibi olur; klinik sahibi sonra kendi ekibini
-- mevcut workspace_invites ile davet eder.
-- =====================================================================

create table public.org_invites (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique default internal.random_code(),
  kind         public.workspace_kind not null check (kind in ('clinic', 'solo')),
  -- Önerilen ad; kişi katılırken değiştirebilir.
  name         text not null default '' check (length(name) <= 200),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  used_by      uuid references public.profiles (id) on delete set null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.org_invites enable row level security;
create policy platform_all on public.org_invites for all to authenticated
  using ((select internal.is_platform_admin())) with check ((select internal.is_platform_admin()));
create trigger org_invites_audit after insert or update or delete on public.org_invites
  for each row execute function internal.audit();
grant select, insert, update, delete on public.org_invites to authenticated;
grant all on public.org_invites to service_role;

-- Kayıt formundaki ad profile yazılır (yalnız ilk kayıtta).
create or replace function internal.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 120))
  on conflict do nothing;
  return new;
end $$;

-- Davet kodunun ne olduğu (giriş yapmadan da okunur; kod tahmin edilemez).
-- Asgari bilgi döner: tür, alan adı, rol.
create function public.check_invite(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_code text := upper(trim(p_code));
  v jsonb;
begin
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

-- Kurum davetini kullan: çalışma alanını aç, çağıran sahibi olur.
-- Tek uzman davetinde uzman profili (unvan) önce doldurulmuş olmalı.
create function public.redeem_org_invite(p_code text, p_slug text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.org_invites;
  v_ws uuid;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  select * into v_inv from public.org_invites where code = upper(trim(p_code)) for update;
  if not found or v_inv.used_at is not null or v_inv.expires_at <= now() then
    raise exception 'Davet kodu geçersiz ya da süresi dolmuş' using errcode = 'check_violation';
  end if;
  if v_inv.kind = 'solo' and not exists (select 1 from public.experts where user_id = v_uid) then
    raise exception 'Önce uzman profili oluşturulmalı' using errcode = 'check_violation';
  end if;
  v_ws := public.create_workspace(v_inv.kind, p_slug, p_name);
  update public.org_invites set used_at = now(), used_by = v_uid, workspace_id = v_ws where id = v_inv.id;
  return v_ws;
end $$;

revoke all on function public.check_invite(text) from public;
revoke all on function public.redeem_org_invite(text, text, text) from public, anon;
grant execute on function public.check_invite(text) to anon, authenticated, service_role;
grant execute on function public.redeem_org_invite(text, text, text) to authenticated, service_role;
