-- =====================================================================
-- Uzmanın kendi ayarları ("Ayarlarım"), kurum kilidi ve iki küçük düzeltme
--
-- 1) Uzman yalnız izinli ayarları kendi kapsamında değiştirir; değer, kilit ve
--    yetki sunucuda denetlenir (set_my_setting). Eski geniş "uzman kendi
--    kapsamında her anahtarı yazar" kuralları kaldırılır.
-- 2) Klinik (ya da platform) bir ayarı "Uzmanlar değiştiremez" diye kilitler:
--    team.expert_locked listesi. Kilitliyken uzmanın değeri silinmez, yok sayılır.
--    Çözümleme tek kuralda: internal.ws_setting (TS karşılığı resolveSetting).
-- 3) Uzmanı olmayan danışanlar: hiçbir uzmana (kayıt, atama, randevu) bağlı
--    olmayan etkin danışanlar (yalnız yönetici).
-- 4) Paylaşılan duygu notu: yalnız randevusu olan uzman da okur (iptal sayılmaz).
--    internal.my_clients genişletilmedi; yalnız duygu kuralı.
-- =====================================================================

-- İzinli anahtarlar ve değer kuralları. packages/shared EXPERT_EDITABLE_KEYS ile
-- aynı olmalı (shared settings.test.ts bu dosyayı okuyup karşılaştırır).
create function internal.expert_setting_rule(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select ('{
    "sessions.durations":{"type":"int_list","min":10,"max":180,"minItems":1,"maxItems":6},
    "sessions.expert_buffer_minutes":{"type":"int","min":0,"max":60},
    "sessions.offers_intake":{"type":"boolean"},
    "sessions.intake_minutes":{"type":"int","min":10,"max":90},
    "sessions.video_join_before_minutes":{"type":"int","min":0,"max":60},
    "sessions.reminder_offsets_minutes":{"type":"int_list","min":5,"max":10080,"minItems":0,"maxItems":4},
    "reminders.exercise_mode":{"type":"enum","options":["none","daily","after_session"]},
    "reminders.exercise_after_days":{"type":"int","min":0,"max":14},
    "reminders.exercise_time":{"type":"time"},
    "reminders.form_mode":{"type":"enum","options":["none","daily","after_session"]},
    "reminders.form_after_days":{"type":"int","min":0,"max":14},
    "reminders.form_time":{"type":"time"},
    "reminders.assessment_mode":{"type":"enum","options":["none","daily","after_session"]},
    "reminders.assessment_after_days":{"type":"int","min":0,"max":14},
    "reminders.assessment_time":{"type":"time"},
    "assessments.show_scores_to_client":{"type":"boolean"},
    "assessments.overdue_days":{"type":"int","min":1,"max":30}
  }'::jsonb) -> p_key;
$$;

-- Platform ya da klinik bu ayarı uzmanlara kilitlemiş mi? (her düzeyin en son geçerli listesi)
create function internal.expert_setting_locked(p_ws uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from (
      select distinct on (s.scope) s.value
      from public.settings s
      where s.key = 'team.expert_locked' and s.valid_from <= clock_timestamp()
        and (s.valid_to is null or s.valid_to > clock_timestamp())
        and (s.scope = 'global' or (s.scope = 'workspace' and s.workspace_id = p_ws))
      order by s.scope, s.valid_from desc
    ) x
    where jsonb_typeof(x.value) = 'array' and x.value ? p_key);
$$;

create function internal.expert_may_override(p_ws uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_key = 'messages.expert_open'
      or (internal.expert_setting_rule(p_key) is not null
          and not internal.expert_setting_locked(p_ws, p_key));
$$;

-- Tek çözümleme kuralı: uzman > klinik > genel; uzmanın değeri yalnız izinli ve kilitsizse.
create or replace function internal.ws_setting(p_ws uuid, p_key text, p_default jsonb, p_expert uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.value from public.settings s
    where s.key = p_key and s.valid_from <= clock_timestamp()
      and (s.valid_to is null or s.valid_to > clock_timestamp())
      and (s.scope = 'global'
           or (s.scope = 'workspace' and s.workspace_id = p_ws)
           or (s.scope = 'expert' and s.workspace_id = p_ws and s.scope_ref = p_expert
               and p_expert is not null and internal.expert_may_override(p_ws, p_key)))
    order by case s.scope when 'expert' then 0 when 'workspace' then 1 else 2 end, s.valid_from desc
    limit 1
  ), p_default);
$$;

create function internal.expert_setting_valid(p_rule jsonb, v jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  t text := p_rule ->> 'type';
  e jsonb;
  n numeric;
begin
  if t = 'boolean' then
    return jsonb_typeof(v) = 'boolean';
  elsif t = 'int' then
    if jsonb_typeof(v) <> 'number' then return false; end if;
    n := v::text::numeric;
    return n = trunc(n) and n between (p_rule ->> 'min')::numeric and (p_rule ->> 'max')::numeric;
  elsif t = 'enum' then
    return jsonb_typeof(v) = 'string' and (p_rule -> 'options') ? (v #>> '{}');
  elsif t = 'time' then
    return jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$';
  elsif t = 'int_list' then
    if jsonb_typeof(v) <> 'array'
       or jsonb_array_length(v) < (p_rule ->> 'minItems')::int
       or jsonb_array_length(v) > (p_rule ->> 'maxItems')::int then
      return false;
    end if;
    for e in select * from jsonb_array_elements(v) loop
      if jsonb_typeof(e) <> 'number' then return false; end if;
      n := e::text::numeric;
      if n <> trunc(n) or n < (p_rule ->> 'min')::numeric or n > (p_rule ->> 'max')::numeric then
        return false;
      end if;
    end loop;
    return (select count(distinct x) = count(*) from jsonb_array_elements(v) x);
  end if;
  return false;
end $$;

-- Uzman kendi değerini yazar ya da (p_value boşsa) kliniğin ayarına döner.
-- Eski satır silinmez, kapanır: geçmiş korunur.
create function public.set_my_setting(p_workspace_id uuid, p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rule jsonb := internal.expert_setting_rule(p_key);
  v_now timestamptz := clock_timestamp();
  v_reset boolean := p_value is null or jsonb_typeof(p_value) = 'null';
begin
  if not internal.has_ws_role(p_workspace_id, '{expert}') then
    raise exception 'Bu ayarları yalnız bu kliniğin uzmanları değiştirebilir'
      using errcode = 'insufficient_privilege';
  end if;
  if v_rule is null then
    raise exception 'Bu ayarı uzman değiştiremez; kurum belirler' using errcode = 'insufficient_privilege';
  end if;
  if internal.expert_setting_locked(p_workspace_id, p_key) then
    raise exception 'Bu ayarı kurum belirliyor' using errcode = 'insufficient_privilege';
  end if;
  if not v_reset and not internal.expert_setting_valid(v_rule, p_value) then
    raise exception 'Geçersiz değer' using errcode = 'invalid_parameter_value';
  end if;
  update public.settings set valid_to = v_now
  where key = p_key and scope = 'expert' and workspace_id = p_workspace_id
    and scope_ref = auth.uid() and valid_to is null and valid_from < v_now;
  if not v_reset then
    insert into public.settings (key, scope, workspace_id, scope_ref, value, valid_from, created_by)
    values (p_key, 'expert', p_workspace_id, auth.uid(), p_value, v_now, auth.uid());
  end if;
end $$;

-- Artık uzman ayar tablosuna doğrudan yazamaz: yalnız set_my_setting / set_my_messaging.
drop policy expert_self_write on public.settings;
drop policy expert_self_close on public.settings;

-- Hiçbir uzmana bağlı olmayan etkin danışanlar (yalnız yönetici; yalnız kimlikler).
create function public.unassigned_clients(p_workspace_id uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id
  from public.workspace_members m
  where internal.has_ws_role(p_workspace_id, internal.manager_roles())
    and m.workspace_id = p_workspace_id and m.role = 'client' and m.status = 'active'
    and not exists (
      select 1 from public.enrollments e
      where e.workspace_id = p_workspace_id and e.client_id = m.user_id and e.expert_id is not null
        and e.status in ('pending_intake', 'pending_payment', 'active', 'frozen'))
    and not exists (
      select 1 from public.assignments a
      where a.workspace_id = p_workspace_id and a.client_id = m.user_id and a.expert_id is not null)
    and not exists (
      select 1 from public.appointments ap
      where ap.workspace_id = p_workspace_id and ap.client_id = m.user_id and ap.status <> 'cancelled');
$$;

-- Duygu notu: kendi uzmanı = kayıt/atama uzmanı ya da iptal edilmemiş randevusu olan uzman.
drop policy staff_read on public.mood_entries;
create policy staff_read on public.mood_entries for select to authenticated
  using (
    shared
    and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])
    and (client_id = any ((select internal.my_clients())::uuid[])
         or exists (
           select 1 from public.appointments ap
           where ap.workspace_id = mood_entries.workspace_id and ap.client_id = mood_entries.client_id
             and ap.expert_id = (select auth.uid()) and ap.status <> 'cancelled')));

revoke all on function internal.expert_setting_rule(text), internal.expert_setting_locked(uuid, text),
  internal.expert_may_override(uuid, text), internal.expert_setting_valid(jsonb, jsonb) from public;
revoke all on function public.set_my_setting(uuid, text, jsonb),
  public.unassigned_clients(uuid) from public, anon;
grant execute on function public.set_my_setting(uuid, text, jsonb),
  public.unassigned_clients(uuid) to authenticated;
