-- =====================================================================
-- Imustro v2 · İçerik kütüphanesi özeti
--
-- Kütüphane ekranı tek sorguyla açılır: alanın kendi programları ve
-- egzersiz formları + Imustro kütüphanesindeki yayında olanlar; her biri
-- için son sürümün modül/hafta/sayfa (formlarda alan) sayısı ve bu
-- alanda o içerikle çalışan danışan sayısı.
-- security invoker: satırlar ve sayılar çağıranın RLS izinleriyle süzülür
-- (platform yöneticisi bakım tablolarını göremez, danışan sayısı 0 gelir).
-- =====================================================================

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
  clients              integer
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
    where p.workspace_id = p_workspace_id or p.visibility = 'library'
  ),
  forms as (
    select i.id, i.workspace_id, i.name, i.description, i.visibility, i.source_version_id is not null as copied,
           (select v.id from public.instrument_versions v where v.instrument_id = i.id and v.status = 'published' limit 1) as pub_id,
           (select v.version from public.instrument_versions v where v.instrument_id = i.id and v.status = 'published' limit 1) as pub_v,
           (select max(v.version) from public.instrument_versions v where v.instrument_id = i.id and v.status = 'draft') as draft_v,
           (select v.definition from public.instrument_versions v where v.instrument_id = i.id order by v.version desc limit 1) as last_def
    from public.instruments i
    where i.purpose = 'exercise' and (i.workspace_id = p_workspace_id or i.visibility = 'library')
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
            where a.workspace_id = p_workspace_id and a.status = 'active') x)
  from progs g
  where g.workspace_id = p_workspace_id or g.pub_id is not null
  union all
  select 'form', f.id, f.workspace_id, f.name, f.description, null, f.visibility, f.copied,
         f.pub_id, f.pub_v, f.draft_v, null, null, null,
         coalesce(jsonb_array_length(f.last_def -> 'items'), 0),
         (select count(distinct a.client_id)::int from public.assignments a
            join public.instrument_versions v on v.id = a.instrument_version_id and v.instrument_id = f.id
            where a.workspace_id = p_workspace_id and a.status = 'active')
  from forms f
  where f.workspace_id = p_workspace_id or f.pub_id is not null
  order by 4;
$$;

revoke all on function public.library_overview(uuid) from public, anon;
grant execute on function public.library_overview(uuid) to authenticated, service_role;
