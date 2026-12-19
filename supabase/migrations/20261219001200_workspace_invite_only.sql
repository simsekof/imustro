-- Güvenlik: kurum / bağımsız uzman alanı yalnız geçerli bir davet koduyla (redeem_org_invite)
-- ya da platform yöneticisi tarafından açılır. Önceden giriş yapmış herkes doğrudan
-- create_workspace çağırarak davetsiz alan açabiliyordu (başkasının verisine erişim yoktu).

create function internal.create_workspace(p_kind public.workspace_kind, p_slug text, p_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then raise exception 'Giriş gerekli' using errcode = 'insufficient_privilege'; end if;
  if p_kind = 'platform' and not internal.is_platform_admin() then
    raise exception 'Platform çalışma alanı açılamaz' using errcode = 'insufficient_privilege';
  end if;
  insert into public.workspaces (kind, slug, name) values (p_kind, lower(p_slug), p_name) returning id into v_id;
  insert into public.workspace_branding (workspace_id, display_name) values (v_id, left(p_name, 80));
  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, v_uid, 'owner');
  if p_kind = 'solo' then
    insert into public.workspace_members (workspace_id, user_id, role) values (v_id, v_uid, 'expert');
  end if;
  return v_id;
end $$;

create or replace function public.create_workspace(p_kind public.workspace_kind, p_slug text, p_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.is_platform_admin() then
    raise exception 'Yeni çalışma alanı yalnız davet koduyla açılır' using errcode = 'insufficient_privilege';
  end if;
  return internal.create_workspace(p_kind, p_slug, p_name);
end $$;

create or replace function public.redeem_org_invite(p_code text, p_slug text, p_name text) returns uuid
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
  v_ws := internal.create_workspace(v_inv.kind, p_slug, p_name);
  update public.org_invites set used_at = now(), used_by = v_uid, workspace_id = v_ws where id = v_inv.id;
  return v_ws;
end $$;

revoke all on function internal.create_workspace(public.workspace_kind, text, text) from public, anon, authenticated;
