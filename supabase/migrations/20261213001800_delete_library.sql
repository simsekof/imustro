-- Kütüphanede silme.
-- Hiç kullanılmamış içerik (danışana atanmamış, yanıtı yok, başka içerikte
-- kullanılmıyor) tamamen silinir. Kullanılmış içerik ARŞİVLENİR: listelerden
-- kalkar, yeni atama/kayıt/kopya yapılamaz; ama danışanların mevcut atamaları
-- ve geçmiş kayıtları (KVKK saklama yükümlülüğü, gelişim grafiği) bozulmaz.

alter table public.programs    add column archived_at timestamptz;
alter table public.instruments add column archived_at timestamptz;

-- Oluşturan kişi her zaman kaydedilir (uzman kendi içeriğini silebilsin diye).
create function internal.set_created_by() returns trigger
language plpgsql as $$
begin
  new.created_by := coalesce(new.created_by, (select auth.uid()));
  return new;
end $$;
create trigger programs_created_by before insert on public.programs
  for each row execute function internal.set_created_by();
create trigger instruments_created_by before insert on public.instruments
  for each row execute function internal.set_created_by();

-- Bir içerik kullanılıyor mu? (silmek yerine arşivlemek gerekir mi)
create function internal.program_in_use(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e join public.program_versions v on v.id = e.program_version_id
                 where v.program_id = p_id)
      or exists (select 1 from public.assignments a join public.program_versions v on v.id = a.program_version_id
                 where v.program_id = p_id);
$$;

create function internal.instrument_in_use(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assessment_responses r where r.instrument_id = p_id)
      or exists (select 1 from public.assignments a join public.instrument_versions v on v.id = a.instrument_version_id
                 where v.instrument_id = p_id)
      -- Bir programın sayfasında (ölçek ya da egzersiz bloğu) kullanılıyor.
      or exists (select 1 from public.blocks b join public.instrument_versions v
                   on v.id::text = b.props ->> 'instrumentVersionId'
                 where v.instrument_id = p_id);
$$;

-- Sonuç: 'deleted' ya da 'archived'.
create function public.delete_library_item(p_item_type text, p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ws      uuid;
  v_creator uuid;
  v_uid     uuid := (select auth.uid());
begin
  if p_item_type = 'program' then
    select workspace_id, created_by into v_ws, v_creator from public.programs where id = p_id and archived_at is null;
  elsif p_item_type in ('form', 'instrument') then
    select workspace_id, created_by into v_ws, v_creator from public.instruments where id = p_id and archived_at is null;
  else
    raise exception 'Bilinmeyen içerik türü: %', p_item_type using errcode = 'invalid_parameter_value';
  end if;
  if v_ws is null then
    raise exception 'İçerik bulunamadı' using errcode = 'no_data_found';
  end if;
  -- Yöneticiler (sahip/yönetici) her içeriği, uzman yalnız kendi oluşturduğunu siler.
  if not (internal.has_ws_role(v_ws, internal.manager_roles())
          or (coalesce(v_creator = v_uid, false) and internal.has_ws_role(v_ws, internal.staff_roles()))) then
    raise exception 'Bu içeriği silme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;

  if p_item_type = 'program' then
    if internal.program_in_use(p_id) then
      update public.programs set archived_at = now() where id = p_id;
      return 'archived';
    end if;
    delete from public.programs where id = p_id;
  else
    if internal.instrument_in_use(p_id) then
      update public.instruments set archived_at = now() where id = p_id;
      return 'archived';
    end if;
    delete from public.instruments where id = p_id;
  end if;
  return 'deleted';
end $$;

revoke all on function public.delete_library_item(text, uuid) from public, anon;
grant execute on function public.delete_library_item(text, uuid) to authenticated, service_role;
grant execute on function internal.program_in_use(uuid), internal.instrument_in_use(uuid) to authenticated, service_role;

-- Arşivden geri alma (silmeyle aynı yetki).
create function public.restore_library_item(p_item_type text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ws      uuid;
  v_creator uuid;
begin
  if p_item_type = 'program' then
    select workspace_id, created_by into v_ws, v_creator from public.programs where id = p_id and archived_at is not null;
  elsif p_item_type in ('form', 'instrument') then
    select workspace_id, created_by into v_ws, v_creator from public.instruments where id = p_id and archived_at is not null;
  else
    raise exception 'Bilinmeyen içerik türü: %', p_item_type using errcode = 'invalid_parameter_value';
  end if;
  if v_ws is null then
    raise exception 'Arşivde böyle bir içerik yok' using errcode = 'no_data_found';
  end if;
  if not (internal.has_ws_role(v_ws, internal.manager_roles())
          or (coalesce(v_creator = (select auth.uid()), false) and internal.has_ws_role(v_ws, internal.staff_roles()))) then
    raise exception 'Bu içeriği geri alma yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_item_type = 'program' then
    update public.programs set archived_at = null where id = p_id;
  else
    update public.instruments set archived_at = null where id = p_id;
  end if;
end $$;

revoke all on function public.restore_library_item(text, uuid) from public, anon;
grant execute on function public.restore_library_item(text, uuid) to authenticated, service_role;

-- Arşivlenmiş içerikle yeni iş başlatılamaz (eskiler sürer).
create function internal.assert_not_archived() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_prog uuid;
  v_inst uuid;
begin
  if tg_table_name in ('assignments', 'enrollments') then
    v_prog := new.program_version_id;
    if tg_table_name = 'assignments' then
      v_inst := new.instrument_version_id;
    end if;
  else
    -- programs / instruments: kütüphaneden kopya
    if tg_table_name = 'programs' then
      v_prog := new.source_version_id;
    else
      v_inst := new.source_version_id;
    end if;
  end if;
  if v_prog is not null and exists (
       select 1 from public.program_versions v join public.programs p on p.id = v.program_id
       where v.id = v_prog and p.archived_at is not null) then
    raise exception 'Bu içerik silinmiş (arşivde); yeni atama ya da kopya yapılamaz' using errcode = 'check_violation';
  end if;
  if v_inst is not null and exists (
       select 1 from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
       where v.id = v_inst and i.archived_at is not null) then
    raise exception 'Bu içerik silinmiş (arşivde); yeni atama ya da kopya yapılamaz' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger assignments_not_archived before insert on public.assignments
  for each row execute function internal.assert_not_archived();
create trigger enrollments_not_archived before insert on public.enrollments
  for each row execute function internal.assert_not_archived();
create trigger programs_source_not_archived before insert on public.programs
  for each row execute function internal.assert_not_archived();
create trigger instruments_source_not_archived before insert on public.instruments
  for each row execute function internal.assert_not_archived();

drop function public.library_overview(uuid);
create function public.library_overview(p_workspace_id uuid)
returns table (
  item_type            text,      -- 'program' | 'form'
  id                   uuid,
  workspace_id         uuid,
  name                 text,
  description          text,
  program_kind         text,      -- programlarda 'course' | 'exercise'
  visibility           public.visibility,
  copied               boolean,   -- kütüphaneden kopya mı
  published_version_id uuid,
  published_version    integer,
  draft_version        integer,
  modules              integer,
  weeks                integer,
  pages                integer,
  fields               integer,
  clients              integer,
  approaches           uuid[]
)
language sql stable security invoker set search_path = '' as $$
  with progs as (
    select p.id, p.workspace_id, p.name, p.description, p.kind::text as kind, p.visibility,
           p.source_version_id is not null as copied,
           (select v.id from public.program_versions v where v.program_id = p.id and v.status = 'published' limit 1) as pub_id,
           (select v.version from public.program_versions v where v.program_id = p.id and v.status = 'published' limit 1) as pub_v,
           (select max(v.version) from public.program_versions v where v.program_id = p.id and v.status = 'draft') as draft_v,
           (select v.id from public.program_versions v where v.program_id = p.id order by v.version desc limit 1) as last_id
    from public.programs p
    where p.archived_at is null and (p.workspace_id = p_workspace_id or p.visibility = 'library')
  ),
  forms as (
    select i.id, i.workspace_id, i.name, i.description, i.visibility, i.source_version_id is not null as copied,
           (select v.id from public.instrument_versions v where v.instrument_id = i.id and v.status = 'published' limit 1) as pub_id,
           (select v.version from public.instrument_versions v where v.instrument_id = i.id and v.status = 'published' limit 1) as pub_v,
           (select max(v.version) from public.instrument_versions v where v.instrument_id = i.id and v.status = 'draft') as draft_v,
           (select v.definition from public.instrument_versions v where v.instrument_id = i.id order by v.version desc limit 1) as last_def
    from public.instruments i
    where i.purpose = 'exercise' and i.archived_at is null
      and (i.workspace_id = p_workspace_id or i.visibility = 'library')
  )
  select 'program', g.id, g.workspace_id, g.name, g.description, g.kind, g.visibility, g.copied,
         g.pub_id, g.pub_v, g.draft_v,
         (select count(*)::int from public.modules m where m.program_version_id = g.last_id),
         (select count(*)::int from public.weeks w where w.program_version_id = g.last_id),
         (select count(*)::int from public.pages pg where pg.program_version_id = g.last_id),
         null::int,
         (select count(distinct c)::int from (
            select e.client_id as c from public.enrollments e
            join public.program_versions v on v.id = e.program_version_id and v.program_id = g.id
            where e.workspace_id = p_workspace_id and e.status not in ('completed', 'cancelled')
            union
            select a.client_id from public.assignments a
            join public.program_versions v on v.id = a.program_version_id and v.program_id = g.id
            where a.workspace_id = p_workspace_id and a.status = 'active') x),
         array(select pa.approach_id from public.program_approaches pa where pa.program_id = g.id)
  from progs g
  where g.workspace_id = p_workspace_id or g.pub_id is not null
  union all
  select 'form', f.id, f.workspace_id, f.name, f.description, null, f.visibility, f.copied,
         f.pub_id, f.pub_v, f.draft_v, null, null, null,
         coalesce(jsonb_array_length(f.last_def -> 'items'), 0),
         (select count(distinct a.client_id)::int from public.assignments a
            join public.instrument_versions v on v.id = a.instrument_version_id and v.instrument_id = f.id
            where a.workspace_id = p_workspace_id and a.status = 'active'),
         array(select ia.approach_id from public.instrument_approaches ia where ia.instrument_id = f.id)
  from forms f
  where f.workspace_id = p_workspace_id or f.pub_id is not null
  order by 4;
$$;

revoke all on function public.library_overview(uuid) from public, anon;
grant execute on function public.library_overview(uuid) to authenticated, service_role;
