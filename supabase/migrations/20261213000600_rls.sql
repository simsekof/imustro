-- =====================================================================
-- Imustro v2 · Satır güvenliği (RLS) — kiracı ayrımı burada.
--
-- İlkeler:
--  * Her tablo RLS açık; anonim kullanıcı hiçbir tabloyu görmez.
--  * Bir çalışma alanının verisini yalnız o alanın üyeleri, rolleri ölçüsünde görür.
--  * Platform yöneticisi her şeyi okur (destek), yazma yetkisi tablo tablo.
--  * Performans: kullanıcının alanları/danışanları/sürümleri dizi döndüren
--    yardımcılarla (select ...) içinde sorgu başına BİR kez hesaplanır.
-- =====================================================================

-- Okunabilir program sürümleri: kendi alanlarımın tüm sürümleri (personel),
-- kütüphanenin yayındaki sürümleri (herhangi bir alanda personel isem),
-- danışan olarak kayıtlı ya da atanmış olduğum sürümler.
create function internal.my_readable_versions() returns uuid[]
language sql stable security definer set search_path = '' as $$
  with staff as (select unnest(internal.my_ws(internal.staff_roles())) as ws)
  select coalesce(array_agg(distinct id), '{}') from (
    select v.id from public.program_versions v join public.programs p on p.id = v.program_id
    where p.workspace_id in (select ws from staff)
    union
    select v.id from public.program_versions v join public.programs p on p.id = v.program_id
    where p.visibility = 'library' and v.status = 'published' and exists (select 1 from staff)
    union
    select program_version_id from public.enrollments where client_id = (select auth.uid())
    union
    select program_version_id from public.assignments
    where client_id = (select auth.uid()) and program_version_id is not null
  ) x;
$$;

create function internal.my_editable_versions() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(v.id), '{}')
  from public.program_versions v join public.programs p on p.id = v.program_id
  where p.workspace_id = any (internal.my_ws(internal.staff_roles()));
$$;

-- Hangi profilleri görebilirim: kendim; yönettiğim alanların üyeleri;
-- üyesi olduğum alanların personeli (danışan uzmanını görür); kendi danışanlarım.
create function internal.my_visible_profiles() returns uuid[]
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
    select unnest(internal.my_clients())
  ) x;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'platform_admins', 'workspaces', 'workspace_branding', 'workspace_members', 'workspace_invites',
    'expert_titles', 'experts', 'projects', 'tracks',
    'programs', 'program_versions', 'modules', 'weeks', 'days', 'pages', 'blocks', 'rules',
    'instruments', 'instrument_versions',
    'settings', 'price_items', 'price_lists', 'revenue_splits', 'audit_log',
    'enrollments', 'enrollment_weeks', 'journey_events', 'assignments', 'assessment_responses'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    -- KVKK: klinik veri sorumlusu, biz veri işleyeniz. Danışan bakım verisi (kayıt, atama,
    -- yolculuk, ölçüm yanıtı) platform yöneticisine açılmaz; yalnız kliniğin kendi rolleri görür.
    if t not in ('enrollments', 'enrollment_weeks', 'journey_events', 'assignments',
                 'assessment_responses', 'audit_log') then
      execute format(
        'create policy platform_read on public.%I for select to authenticated using ((select internal.is_platform_admin()))', t);
    end if;
  end loop;
end $$;

-- Denetim kaydında platform yalnız bakım dışı tabloların izini görür.
create policy platform_read on public.audit_log for select to authenticated using (
  (select internal.is_platform_admin()) and table_name not in ('enrollments', 'assignments'));

-- Platform yöneticisinin yazabildiği ortak tablolar.
do $$
declare t text;
begin
  foreach t in array array['platform_admins', 'workspaces', 'expert_titles', 'experts', 'price_items', 'tracks'] loop
    execute format(
      'create policy platform_write on public.%I for all to authenticated
         using ((select internal.is_platform_admin())) with check ((select internal.is_platform_admin()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Kimlik ve üyelik
-- ---------------------------------------------------------------------
create policy visible_read on public.profiles for select to authenticated
  using (id = any ((select internal.my_visible_profiles())::uuid[]));
create policy self_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy self_read on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

create policy member_read on public.workspaces for select to authenticated
  using (id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[]));
-- Yönetici adı değiştirebilir; tür, paket ve durum yalnız platformda (tetikleyici).
create policy manager_update on public.workspaces for update to authenticated
  using (id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
create function internal.guard_workspace_update() returns trigger
language plpgsql as $$
begin
  if (select auth.uid()) is not null and not internal.is_platform_admin()
     and (new.kind, new.plan_code, new.status, new.slug) is distinct from (old.kind, old.plan_code, old.status, old.slug) then
    raise exception 'Tür, paket, durum ve adres yalnız platform tarafından değiştirilir' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger workspaces_update_guard before update on public.workspaces
  for each row execute function internal.guard_workspace_update();

create policy member_read on public.workspace_branding for select to authenticated
  using (workspace_id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[]));
create policy manager_write on public.workspace_branding for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));

-- Üyelik: kendi satırlarım; yönettiğim alanın tüm üyeleri; üyesi olduğum alanın
-- personeli; kendi danışanlarımın satırları. Danışan diğer danışanları göremez.
create policy visible_read on public.workspace_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
    or (role = any (internal.staff_roles()) and workspace_id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[]))
    or (user_id = any ((select internal.my_clients())::uuid[]) and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])));
create policy manager_write on public.workspace_members for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
-- Kişi bir alandan kendisi ayrılabilir (son sahip kuralı tetikleyicide).
create policy self_leave on public.workspace_members for delete to authenticated
  using (user_id = (select auth.uid()));

create policy manager_all on public.workspace_invites for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));

create policy public_read on public.expert_titles for select to authenticated using (active);

-- Uzman profili: doğrulanmış olanlar ve görebildiğim kişiler; kişi kendi profilini açar/günceller.
create policy visible_read on public.experts for select to authenticated
  using (status = 'verified' or user_id = any ((select internal.my_visible_profiles())::uuid[]));
create policy self_insert on public.experts for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'unverified');
create policy self_update on public.experts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create function internal.guard_expert_self_update() returns trigger
language plpgsql as $$
begin
  -- Sunucu tarafı (oturumsuz: service_role, migration) ve platform kısıtlanmaz.
  if (select auth.uid()) is not null and not internal.is_platform_admin()
     and (to_jsonb(new) - 'bio' - 'title_code' - 'updated_at') is distinct from (to_jsonb(old) - 'bio' - 'title_code' - 'updated_at') then
    raise exception 'Uzman yalnız unvanını ve tanıtım metnini değiştirebilir' using errcode = 'insufficient_privilege';
  end if;
  -- Unvan değişirse doğrulama yeniden gerekir.
  if (select auth.uid()) is not null and new.title_code <> old.title_code and not internal.is_platform_admin() then
    new.status := 'unverified';
    new.verified_at := null;
  end if;
  return new;
end $$;
create trigger experts_self_update_guard before update on public.experts
  for each row execute function internal.guard_expert_self_update();

create policy manager_all on public.projects for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));

create policy visible_read on public.tracks for select to authenticated
  using (workspace_id is null or workspace_id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[]));
create policy manager_write on public.tracks for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));

-- ---------------------------------------------------------------------
-- İçerik kütüphanesi
-- ---------------------------------------------------------------------
create policy visible_read on public.programs for select to authenticated
  using (
    workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])
    or (visibility = 'library' and cardinality((select internal.my_ws(internal.staff_roles()))) > 0)
    or exists (select 1 from public.program_versions v
               where v.program_id = programs.id and v.id = any ((select internal.my_readable_versions())::uuid[])));
create policy staff_write on public.programs for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));

create policy visible_read on public.program_versions for select to authenticated
  using (id = any ((select internal.my_readable_versions())::uuid[]));
create policy staff_write on public.program_versions for all to authenticated
  using (id = any ((select internal.my_editable_versions())::uuid[]))
  with check (internal.has_ws_role((select workspace_id from public.programs where id = program_id), internal.staff_roles()));

do $$
declare t text;
begin
  foreach t in array array['modules', 'weeks', 'days', 'pages', 'blocks'] loop
    execute format(
      'create policy visible_read on public.%I for select to authenticated
         using (program_version_id = any ((select internal.my_readable_versions())::uuid[]))', t);
  end loop;
  foreach t in array array['modules', 'weeks', 'days', 'pages', 'blocks', 'rules'] loop
    execute format(
      'create policy staff_write on public.%I for all to authenticated
         using (program_version_id = any ((select internal.my_editable_versions())::uuid[]))
         with check (program_version_id = any ((select internal.my_editable_versions())::uuid[]))', t);
  end loop;
end $$;
-- Kurallar danışana açılmaz (sunucuda değerlendirilir): yalnız içerik sahibi personel okur.
create policy staff_read on public.rules for select to authenticated
  using (program_version_id = any ((select internal.my_editable_versions())::uuid[]));

-- ---------------------------------------------------------------------
-- Ölçme araçları
-- ---------------------------------------------------------------------
create policy visible_read on public.instruments for select to authenticated
  using (
    workspace_id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[])
    or visibility = 'library');
create policy staff_write on public.instruments for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));

-- Soru metinleri: personel taslakları da görür; danışan yalnız yayındakileri.
create policy visible_read on public.instrument_versions for select to authenticated
  using (exists (
    select 1 from public.instruments i where i.id = instrument_id and (
      i.workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])
      or (status <> 'draft' and (i.visibility = 'library'
          or i.workspace_id = any ((select internal.my_ws('{client}'))::uuid[]))))));
create policy staff_write on public.instrument_versions for all to authenticated
  using (internal.has_ws_role((select workspace_id from public.instruments where id = instrument_id), internal.staff_roles()))
  with check (internal.has_ws_role((select workspace_id from public.instruments where id = instrument_id), internal.staff_roles()));

-- Yanıtlar: danışan kendi yanıtlarını; yönetici alanındakileri; uzman kendi danışanlarınınkini.
-- Yazma yalnız submit_assessment ile (doğrudan insert politikası yok).
create policy visible_read on public.assessment_responses for select to authenticated
  using (
    client_id = (select auth.uid())
    or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
    or (client_id = any ((select internal.my_clients())::uuid[]) and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])));

-- ---------------------------------------------------------------------
-- Ayarlar ve fiyatlar
-- ---------------------------------------------------------------------
-- Genel ayarları herkes, alan ayarlarını üyeler okur (istemci kendi bağlamını çözer).
create policy visible_read on public.settings for select to authenticated
  using (workspace_id is null or workspace_id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[]));
create policy manager_write on public.settings for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
-- Uzman kendi tercihlerini (ör. ön görüşme sunuyor mu) kendi kapsamında yazar.
create policy expert_self_write on public.settings for insert to authenticated
  with check (scope = 'expert' and scope_ref = (select auth.uid())
              and workspace_id = any ((select internal.my_ws('{expert}'))::uuid[]));
create policy expert_self_close on public.settings for update to authenticated
  using (scope = 'expert' and scope_ref = (select auth.uid()))
  with check (scope = 'expert' and scope_ref = (select auth.uid()));
create policy platform_write on public.settings for all to authenticated
  using (workspace_id is null and (select internal.is_platform_admin()))
  with check (workspace_id is null and (select internal.is_platform_admin()));

create policy public_read on public.price_items for select to authenticated using (true);
create policy member_read on public.price_lists for select to authenticated
  using (workspace_id = any ((select internal.my_ws('{owner,admin,expert,client}'))::uuid[]));
create policy manager_write on public.price_lists for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
create policy manager_all on public.revenue_splits for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));

create policy manager_read on public.audit_log for select to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));

-- ---------------------------------------------------------------------
-- Danışan süreci
-- ---------------------------------------------------------------------
create function internal.can_read_enrollment(p_enrollment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e
    where e.id = p_enrollment and (
      e.client_id = (select auth.uid()) or e.expert_id = (select auth.uid())
      or e.workspace_id = any (internal.my_ws(internal.manager_roles())))
  );
$$;

create policy participant_read on public.enrollments for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
-- Kayıt açma/güncelleme: alan yöneticisi ya da danışanın uzmanı (bütünlük tetikleyicide).
create policy staff_write on public.enrollments for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
         or (expert_id = (select auth.uid()) and workspace_id = any ((select internal.my_ws('{expert}'))::uuid[])))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
         or (expert_id = (select auth.uid()) and workspace_id = any ((select internal.my_ws('{expert}'))::uuid[])));

create policy participant_read on public.enrollment_weeks for select to authenticated
  using (internal.can_read_enrollment(enrollment_id));
create policy staff_write on public.enrollment_weeks for all to authenticated
  using (exists (select 1 from public.enrollments e where e.id = enrollment_id and (
           e.workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]) or e.expert_id = (select auth.uid()))))
  with check (exists (select 1 from public.enrollments e where e.id = enrollment_id and (
           e.workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]) or e.expert_id = (select auth.uid()))));
create policy participant_read on public.journey_events for select to authenticated
  using (internal.can_read_enrollment(enrollment_id));

create policy participant_read on public.assignments for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
create policy staff_write on public.assignments for all to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
         or (expert_id = (select auth.uid()) and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])))
  with check (workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
         or (expert_id = (select auth.uid()) and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])));
