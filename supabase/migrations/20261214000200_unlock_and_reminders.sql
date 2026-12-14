-- =====================================================================
-- Imustro v2 · Programın açılış şekli ve katmanlı hatırlatmalar
--
-- 1. Açılış şekli (program_versions.unlock): haftalar uzman seansıyla mı
--    ({"mode":"session"}) yoksa takvimle mi ({"mode":"calendar","everyDays":7})
--    açılır. Sürüme aittir: yayındaki sürümü kullanan danışan etkilenmez.
-- 2. Programa özel hatırlatmalar (program_versions.reminders): boş anahtar
--    = genel ayar (settings: reminders.*). Haftalık programda
--    {newWeek, inactivityDays, time, expertAlertDay}; egzersiz programında
--    {reminder} (egzersizin kendi hatırlatması).
-- 3. Ekran bloklarında (form, egzersiz, ölçek) `props.reminder` o içeriğin
--    YALNIZ bu programdaki hatırlatmasıdır; içeriğin aslı değişmez.
--    Katman sırası: programa özel > içeriğin kendi ayarı > türün genel
--    varsayılanı > (izin varsa) danışanın seçimi. Çözüm ortak pakette
--    (effectiveReminder) tek yerde.
-- 4. Egzersiz bloğu (type 'practice') bir egzersiz programının yayındaki
--    sürümünü gösterir; kullanılan egzersiz silinmez, arşivlenir.
-- =====================================================================

create function internal.valid_unlock(u jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(u) = 'object'
    and (u ->> 'mode' = 'session' and u - 'mode' = '{}'::jsonb
         or u ->> 'mode' = 'calendar'
            and jsonb_typeof(u -> 'everyDays') = 'number'
            and (u ->> 'everyDays') ~ '^([1-9]|[12][0-9]|30)$'
            and u - 'mode' - 'everyDays' = '{}'::jsonb);
$$;

create function internal.valid_program_reminders(r jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(r) = 'object'
    and (r -> 'newWeek' is null or jsonb_typeof(r -> 'newWeek') = 'boolean')
    and (r -> 'inactivityDays' is null or (r ->> 'inactivityDays') ~ '^([1-9]|[12][0-9]|30)$')
    and (r -> 'expertAlertDay' is null or (r ->> 'expertAlertDay') ~ '^([2-9]|1[0-4])$')
    and (r -> 'time' is null or coalesce(r ->> 'time', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    and internal.valid_reminder(r -> 'reminder')
    and r - 'newWeek' - 'inactivityDays' - 'expertAlertDay' - 'time' - 'reminder' = '{}'::jsonb;
$$;

alter table public.program_versions
  add column unlock jsonb not null default '{"mode":"session"}'
    check (internal.valid_unlock(unlock)),
  add column reminders jsonb not null default '{}'
    check (internal.valid_program_reminders(reminders));
comment on column public.program_versions.unlock is
  'Haftaların açılışı: {"mode":"session"} ya da {"mode":"calendar","everyDays":N}.';
comment on column public.program_versions.reminders is
  'Programa özel hatırlatma ayarları; olmayan anahtar genel ayardan gelir.';

-- Yayındaki sürümün açılış şekli ve hatırlatmaları değişmez (danışanlar ona bağlı).
create function internal.guard_version_settings() returns trigger
language plpgsql as $$
begin
  if old.status <> 'draft'
     and (new.unlock is distinct from old.unlock or new.reminders is distinct from old.reminders) then
    raise exception 'Yayındaki sürümün ayarları değişmez; yeni taslak sürüm açın'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger program_versions_settings_guard before update on public.program_versions
  for each row execute function internal.guard_version_settings();

-- Yeni taslak sürüm ve kopyalar ayarları da taşır: mevcut ağaç kopyalayıcı
-- sarılır, böylece onu çağıran tüm fonksiyonlar değişmeden kalır.
alter function internal.copy_version_tree(uuid, uuid) rename to copy_version_tree_body;
create function internal.copy_version_tree(p_src uuid, p_dst uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.program_versions d
     set unlock = s.unlock, reminders = s.reminders
    from public.program_versions s
   where s.id = p_src and d.id = p_dst;
  perform internal.copy_version_tree_body(p_src, p_dst);
end $$;
revoke all on function internal.copy_version_tree(uuid, uuid) from public, anon;
grant execute on function internal.copy_version_tree(uuid, uuid) to authenticated, service_role;

-- Egzersiz bloğunda kullanılan egzersiz programı da "kullanımda" sayılır.
create or replace function internal.program_in_use(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e join public.program_versions v on v.id = e.program_version_id
                 where v.program_id = p_id)
      or exists (select 1 from public.assignments a join public.program_versions v on v.id = a.program_version_id
                 where v.program_id = p_id)
      or exists (select 1 from public.blocks b join public.program_versions v
                   on v.id::text = b.props ->> 'programVersionId'
                 where v.program_id = p_id and b.type = 'practice');
$$;

-- Taslak sürümün açılış şekli ve hatırlatmaları. (program_versions üzerinde
-- doğrudan yazma RLS'te kendini çağırdığı için tek kapıdan.) null = değiştirme.
create function public.set_version_settings(p_version_id uuid, p_unlock jsonb default null, p_reminders jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.can_edit_version(p_version_id) then
    raise exception 'Yetkisiz' using errcode = 'insufficient_privilege';
  end if;
  update public.program_versions
     set unlock = coalesce(p_unlock, unlock),
         reminders = coalesce(p_reminders, reminders)
   where id = p_version_id;
end $$;
revoke all on function public.set_version_settings(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.set_version_settings(uuid, jsonb, jsonb) to authenticated, service_role;
