-- =====================================================================
-- Imustro v2 · Egzersiz / ödev formları
--
-- Egzersiz formu, ölçek altyapısını (oluşturucu, sürüm, atama, yalnız
-- eklenen yanıtlar, yapay zekâ ile içe aktarma) yeniden kullanır:
-- instruments.purpose = 'exercise'. Yeni alan türleri (uzun not, 0–10
-- kaydırıcı, onay kutusu) tanımda yalnız görünüm ipucudur; veritabanı
-- doğrulaması ve puanlama değişmez.
--
-- 1. Formun varsayılanları (sürümsüz): hatırlatma ve "notlar uzmanla
--    paylaşılsın". Atama açılırken atamaya kopyalanır; uzman atamada
--    değiştirebilir, danışan izin varsa kendi saatini seçer.
-- 2. Paylaşım kararı yanıt kaydedilirken yanıta yazılır ve donar:
--    danışan "paylaşılmaz" diye gördüğü bir notun sonradan açılmasından
--    korunur. Paylaşılmayan yanıtı personel okuyamaz; yalnız doldurulup
--    doldurulmadığını response_log() ile görür.
-- 3. Danışan kendi egzersiz kayıtlarını my_exercise_entries() ile okur.
-- Gönderim (push) ayrı adımda: saatler danışanın yerel saatidir ve
-- notifications.max_per_day sınırı gönderimde uygulanır.
-- =====================================================================

create type public.instrument_purpose as enum ('assessment', 'exercise');

-- Hatırlatma: {mode, time 'SS:DD', days [1..7] (1 = Pazartesi), afterDays, clientCanChange}
create function internal.valid_reminder(r jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select r is null or (
    jsonb_typeof(r) = 'object'
    and coalesce(r ->> 'mode', '') in ('none', 'daily', 'weekdays', 'after_session')
    and (r ->> 'mode' = 'none' or coalesce(r ->> 'time', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    and (r ->> 'mode' <> 'weekdays' or (
          jsonb_typeof(r -> 'days') = 'array'
          and jsonb_array_length(r -> 'days') between 1 and 7
          and not exists (select 1 from jsonb_array_elements(r -> 'days') d where d::text !~ '^[1-7]$')))
    and (r ->> 'mode' <> 'after_session' or (
          jsonb_typeof(r -> 'afterDays') = 'number' and (r ->> 'afterDays') ~ '^([0-9]|1[0-4])$'))
    and (r -> 'clientCanChange' is null or jsonb_typeof(r -> 'clientCanChange') = 'boolean'));
$$;

alter table public.instruments
  add column purpose public.instrument_purpose not null default 'assessment',
  add column exercise_settings jsonb not null default '{}' check (
    jsonb_typeof(exercise_settings) = 'object'
    and internal.valid_reminder(exercise_settings -> 'reminder')
    and (exercise_settings -> 'shareWithExpert' is null
         or jsonb_typeof(exercise_settings -> 'shareWithExpert') = 'boolean'));
comment on column public.instruments.exercise_settings is
  'Egzersiz formu varsayılanları: {reminder, shareWithExpert}. Atamaya kopyalanır.';
create index instruments_ws_purpose_idx on public.instruments (workspace_id, purpose);

alter table public.assignments
  add column reminder jsonb check (internal.valid_reminder(reminder)),
  add column share_with_expert boolean not null default true;
comment on column public.assignments.reminder is
  'Hatırlatma (null = yok). Danışan clientCanChange ise set_my_reminder ile değiştirir.';
comment on column public.assignments.share_with_expert is
  'Kapalıysa yanıtlar personelle paylaşılmaz; yalnız doldurulduğu görünür.';

-- Atama açılırken formun varsayılanları (istemci açıkça vermediyse) kopyalanır.
create function internal.assignment_exercise_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_set jsonb;
begin
  if new.instrument_version_id is null then return new; end if;
  select i.exercise_settings into v_set
  from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.id = new.instrument_version_id and i.purpose = 'exercise';
  if not found then return new; end if;
  if new.reminder is null and v_set ? 'reminder' then new.reminder := v_set -> 'reminder'; end if;
  -- Sütun varsayılanı true; form "paylaşma" diyorsa ve atama aksini istemediyse kapat.
  if new.share_with_expert and (v_set ->> 'shareWithExpert') = 'false' then
    new.share_with_expert := false;
  end if;
  return new;
end $$;
create trigger assignments_exercise_defaults before insert on public.assignments
  for each row execute function internal.assignment_exercise_defaults();

-- ---------------------------------------------------------------------
-- Yanıtın paylaşım durumu: kayıt anında belirlenir, sonra değişmez.
-- ---------------------------------------------------------------------
alter table public.assessment_responses
  add column shared boolean not null default true;

create function internal.response_shared() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assignment_id is not null then
    select a.share_with_expert into new.shared from public.assignments a where a.id = new.assignment_id;
  else
    select coalesce((i.exercise_settings ->> 'shareWithExpert')::boolean, true) into new.shared
    from public.instruments i where i.id = new.instrument_id;
  end if;
  new.shared := coalesce(new.shared, true);
  return new;
end $$;
create trigger assessment_responses_shared before insert on public.assessment_responses
  for each row execute function internal.response_shared();

drop policy staff_read on public.assessment_responses;
create policy staff_read on public.assessment_responses for select to authenticated
  using (
    shared and (
      workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
      or (client_id = any ((select internal.my_clients())::uuid[])
          and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))));

-- Personel: danışanın tüm doldurma kayıtları (içerik olmadan), paylaşılmayanlar dahil.
create function public.response_log(p_workspace_id uuid, p_client_id uuid)
returns table (
  id uuid,
  instrument_id uuid,
  instrument_version_id uuid,
  assignment_id uuid,
  submitted_at timestamptz,
  shared boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or (internal.has_ws_role(p_workspace_id, internal.staff_roles())
              and p_client_id = any (internal.my_clients()))) then
    raise exception 'Bu danışanın kayıtlarını görme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.id, r.instrument_id, r.instrument_version_id, r.assignment_id, r.submitted_at, r.shared
    from public.assessment_responses r
    where r.workspace_id = p_workspace_id and r.client_id = p_client_id
    order by r.submitted_at desc;
end $$;

-- Danışan: kendi egzersiz kayıtları ("Önceki kayıtlarım").
create function public.my_exercise_entries(p_instrument_id uuid default null)
returns table (
  id uuid,
  workspace_id uuid,
  instrument_id uuid,
  instrument_version_id uuid,
  assignment_id uuid,
  submitted_at timestamptz,
  shared boolean,
  answers jsonb
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.workspace_id, r.instrument_id, r.instrument_version_id, r.assignment_id,
         r.submitted_at, r.shared, r.answers
  from public.assessment_responses r
  join public.instruments i on i.id = r.instrument_id and i.purpose = 'exercise'
  where r.client_id = (select auth.uid())
    and (p_instrument_id is null or r.instrument_id = p_instrument_id)
  order by r.submitted_at desc
  limit 500;
$$;

-- Danışan, izin verilmişse hatırlatma saatini/günlerini kendisi seçer ya da kapatır.
create function public.set_my_reminder(p_assignment_id uuid, p_reminder jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_asg public.assignments;
begin
  select * into v_asg from public.assignments where id = p_assignment_id;
  if not found or v_asg.client_id is distinct from (select auth.uid()) or v_asg.status <> 'active' then
    raise exception 'Atama bulunamadı' using errcode = 'check_violation';
  end if;
  if coalesce((v_asg.reminder ->> 'clientCanChange')::boolean, false) is not true then
    raise exception 'Bu hatırlatmayı uzmanınız belirliyor' using errcode = 'insufficient_privilege';
  end if;
  -- Değiştirme izni danışanın elinde kalır (kendi kendini kilitleyemez, yükseltemez).
  p_reminder := coalesce(p_reminder, '{"mode":"none"}') || '{"clientCanChange":true}';
  if not internal.valid_reminder(p_reminder) then
    raise exception 'Geçersiz hatırlatma' using errcode = 'check_violation';
  end if;
  update public.assignments set reminder = p_reminder where id = p_assignment_id;
end $$;

-- Kopyalama: formun türü ve varsayılanları da taşınır.
create or replace function public.copy_instrument_to_workspace(p_source_version_id uuid, p_target_workspace_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src  record;
  v_code text;
  v_inst uuid;
  v_ver  uuid;
begin
  select v.id, v.status, v.definition, i.code, i.name, i.description, i.visibility, i.workspace_id,
         i.copyable, i.license_note, i.purpose, i.exercise_settings
    into v_src
  from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.id = p_source_version_id;
  if not found then raise exception 'Ölçek sürümü bulunamadı' using errcode = 'check_violation'; end if;

  if (select auth.uid()) is not null and not internal.is_platform_admin() then
    if not internal.has_ws_role(p_target_workspace_id, internal.staff_roles()) then
      raise exception 'Hedef çalışma alanında yetkiniz yok' using errcode = 'insufficient_privilege';
    end if;
    if not internal.has_ws_role(v_src.workspace_id, internal.staff_roles()) then
      if not (v_src.visibility = 'library' and v_src.status = 'published') then
        raise exception 'Bu ölçek kopyalanamaz' using errcode = 'insufficient_privilege';
      end if;
      if not v_src.copyable then
        raise exception 'Bu ölçek lisans gereği kopyalanamaz; olduğu gibi kullanabilirsiniz'
          using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;

  v_code := v_src.code;
  while exists (select 1 from public.instruments where workspace_id = p_target_workspace_id and code = v_code) loop
    v_code := left(v_src.code, 58) || '_' || (coalesce(substring(v_code from '_(\d+)$')::int, 1) + 1);
  end loop;

  insert into public.instruments
    (workspace_id, code, name, description, visibility, license_note, source_version_id, created_by,
     purpose, exercise_settings)
  values (p_target_workspace_id, v_code, v_src.name, v_src.description, 'private', v_src.license_note,
          v_src.id, (select auth.uid()), v_src.purpose, v_src.exercise_settings)
  returning id into v_inst;
  insert into public.instrument_versions (instrument_id, version, definition)
  values (v_inst, 1, v_src.definition)
  returning id into v_ver;
  return v_ver;
end $$;

revoke all on function public.response_log(uuid, uuid) from public, anon;
revoke all on function public.my_exercise_entries(uuid) from public, anon;
revoke all on function public.set_my_reminder(uuid, jsonb) from public, anon;
grant execute on function public.response_log(uuid, uuid) to authenticated, service_role;
grant execute on function public.my_exercise_entries(uuid) to authenticated, service_role;
grant execute on function public.set_my_reminder(uuid, jsonb) to authenticated, service_role;
grant execute on function internal.valid_reminder(jsonb) to authenticated, service_role;
grant execute on function internal.assignment_exercise_defaults() to authenticated, service_role;
grant execute on function internal.response_shared() to authenticated, service_role;
