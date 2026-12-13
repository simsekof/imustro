-- =====================================================================
-- Imustro v2 · Terapi yaklaşımları (yalnız Imustro kütüphanesi için)
--
-- Liste koda yazılmaz: platform yöneticisi panelden ekler, adlandırır,
-- sıralar, gizler. Kütüphanedeki program ve formlar bir ya da birden çok
-- yaklaşımla etiketlenir. Klinikler yalnız okur (süzme/gruplama için);
-- kliniğe kopyalanan içerik etiketi taşımaz.
-- =====================================================================

create table public.therapy_approaches (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  position   integer not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index therapy_approaches_name on public.therapy_approaches (lower(name));

create table public.program_approaches (
  program_id  uuid not null references public.programs (id) on delete cascade,
  approach_id uuid not null references public.therapy_approaches (id) on delete cascade,
  primary key (program_id, approach_id)
);
create table public.instrument_approaches (
  instrument_id uuid not null references public.instruments (id) on delete cascade,
  approach_id   uuid not null references public.therapy_approaches (id) on delete cascade,
  primary key (instrument_id, approach_id)
);
create index program_approaches_approach on public.program_approaches (approach_id);
create index instrument_approaches_approach on public.instrument_approaches (approach_id);

-- Etiket yalnız kütüphanedeki (platform) içeriğe konur.
create function internal.assert_library_tag() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'program_approaches' then
    if not exists (select 1 from public.programs p join public.workspaces w on w.id = p.workspace_id
                   where p.id = new.program_id and w.kind = 'platform') then
      raise exception 'Yaklaşım etiketi yalnız Imustro kütüphanesindeki içeriğe konur' using errcode = 'check_violation';
    end if;
  else
    if not exists (select 1 from public.instruments i join public.workspaces w on w.id = i.workspace_id
                   where i.id = new.instrument_id and w.kind = 'platform') then
      raise exception 'Yaklaşım etiketi yalnız Imustro kütüphanesindeki içeriğe konur' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger program_approaches_library before insert on public.program_approaches
  for each row execute function internal.assert_library_tag();
create trigger instrument_approaches_library before insert on public.instrument_approaches
  for each row execute function internal.assert_library_tag();

do $$
declare t text;
begin
  foreach t in array array['therapy_approaches', 'program_approaches', 'instrument_approaches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy everyone_read on public.%I for select to authenticated using (true)', t);
    execute format(
      'create policy platform_write on public.%I for all to authenticated
         using ((select internal.is_platform_admin())) with check ((select internal.is_platform_admin()))', t);
  end loop;
end $$;
grant execute on function internal.assert_library_tag() to authenticated, service_role;

-- Başlangıç listesi (veri; panelden değiştirilebilir).
insert into public.therapy_approaches (name, position) values
  ('Bilişsel davranışçı terapi (BDT)', 1),
  ('Kabul ve kararlılık terapisi (ACT)', 2),
  ('Diyalektik davranış terapisi (DBT)', 3),
  ('Şema terapi', 4),
  ('Bilinçli farkındalık (mindfulness)', 5),
  ('Çözüm odaklı terapi', 6),
  ('Psikoeğitim', 7);

-- Kütüphane özeti yaklaşımları da döndürür (dönüş türü değiştiği için yeniden kurulur).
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
