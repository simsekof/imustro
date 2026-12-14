-- =====================================================================
-- Program düzenleyicisi (sihirbaz, günlere bölme, hafta kopyalama) ve medya.
--
-- • build_program_skeleton: sihirbazın 3 cevabından taslak sürümde bölüm,
--   hafta ve gün iskeleti. Çağıranın yetkisiyle çalışır (RLS + "yayınlanmış
--   içerik değişmez" kuralı geçerli).
-- • set_week_days: bir haftayı günlere böler ya da tek listeye çevirir.
-- • copy_week: haftayı (günleri, ekranları, blokları) aynı sürümde kopyalar.
-- • media_assets: Cloudflare R2'deki dosyaların kaydı. Dosya tarayıcıdan
--   doğrudan R2'ye yüklenir (sunucu bant genişliği yok); burada yalnız
--   anahtar, tür, boyut ve açıklama durur. Sınırlar ayarlardan gelir.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Sihirbaz: p_modules = [{"title":"Başlangıç","weeks":6}, ...]
-- p_day_offsets = seans gününe göre günler (ör. {0,1,3,5}); boş = gün yok.
-- ---------------------------------------------------------------------
create function public.build_program_skeleton(
  p_version_id uuid, p_modules jsonb, p_day_offsets integer[] default '{}'
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_mod    jsonb;
  v_mod_id uuid;
  v_week   uuid;
  v_pos    integer := coalesce((select max(position) from public.modules where program_version_id = p_version_id), 0);
  v_wn     integer;
  v_codes  text[] := array(select code from public.modules where program_version_id = p_version_id);
  v_code   text;
  v_i      integer;
  v_off    integer;
  v_total  integer := 0;
begin
  if jsonb_typeof(p_modules) <> 'array' or jsonb_array_length(p_modules) not between 1 and 20 then
    raise exception 'Bölüm listesi 1–20 öğe olmalı' using errcode = 'check_violation';
  end if;
  if cardinality(p_day_offsets) > 7 then
    raise exception 'Bir hafta en fazla 7 güne bölünür' using errcode = 'check_violation';
  end if;
  for v_mod in select * from jsonb_array_elements(p_modules) loop
    v_wn := (v_mod ->> 'weeks')::integer;
    if v_wn is null or v_wn not between 1 and 52 then
      raise exception 'Bir bölümde 1–52 hafta olur' using errcode = 'check_violation';
    end if;
    v_total := v_total + v_wn;
  end loop;
  if v_total > 104 then
    raise exception 'Program en fazla 104 hafta olabilir' using errcode = 'check_violation';
  end if;

  for v_mod in select * from jsonb_array_elements(p_modules) loop
    v_pos := v_pos + 1;
    v_code := 'bolum_' || v_pos;
    v_i := 1;
    while v_code = any (v_codes) loop
      v_i := v_i + 1;
      v_code := 'bolum_' || v_pos || '_' || v_i;
    end loop;
    v_codes := v_codes || v_code;
    insert into public.modules (program_version_id, position, code, title)
    values (p_version_id, v_pos, v_code,
            coalesce(nullif(btrim(v_mod ->> 'title'), ''), 'Bölüm ' || v_pos))
    returning id into v_mod_id;
    for v_i in 1 .. (v_mod ->> 'weeks')::integer loop
      insert into public.weeks (program_version_id, module_id, position, title)
      values (p_version_id, v_mod_id, v_i, '') returning id into v_week;
      foreach v_off in array (select array(select distinct x from unnest(p_day_offsets) x order by x)) loop
        if v_off not between 0 and 13 then
          raise exception 'Gün, seanstan 0–13 gün sonra olmalı' using errcode = 'check_violation';
        end if;
        insert into public.days (program_version_id, week_id, position, offset_days, title)
        values (p_version_id, v_week,
                (select coalesce(max(position), 0) + 1 from public.days where week_id = v_week), v_off, '');
      end loop;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Günlere böl / tek liste. Boş dizi: günler kalkar, ekranlar haftada kalır.
-- Dolu dizi: eksik günler eklenir, listede olmayan günlerin ekranları ilk
-- güne taşınır ve o günler silinir. Gün yoksa haftanın ekranları ilk güne gider.
-- ---------------------------------------------------------------------
create function public.set_week_days(p_week_id uuid, p_offsets integer[]) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_version uuid;
  v_off     integer;
  v_first   uuid;
  v_offsets integer[] := array(select distinct x from unnest(coalesce(p_offsets, '{}')) x order by x);
begin
  select program_version_id into v_version from public.weeks where id = p_week_id;
  if v_version is null then raise exception 'Hafta bulunamadı' using errcode = 'check_violation'; end if;
  if cardinality(v_offsets) > 7 then
    raise exception 'Bir hafta en fazla 7 güne bölünür' using errcode = 'check_violation';
  end if;

  if cardinality(v_offsets) = 0 then
    update public.pages set day_id = null where week_id = p_week_id and day_id is not null;
    delete from public.days where week_id = p_week_id;
    return;
  end if;

  foreach v_off in array v_offsets loop
    if v_off not between 0 and 13 then
      raise exception 'Gün, seanstan 0–13 gün sonra olmalı' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.days where week_id = p_week_id and offset_days = v_off) then
      insert into public.days (program_version_id, week_id, position, offset_days, title)
      values (v_version, p_week_id,
              (select coalesce(max(position), 0) + 1 from public.days where week_id = p_week_id), v_off, '');
    end if;
  end loop;

  -- Günler seans gününe göre sıralanır.
  with o as (
    select id, row_number() over (order by offset_days nulls last, position) as rn
    from public.days where week_id = p_week_id)
  update public.days d set position = o.rn + 1000 from o where d.id = o.id;
  update public.days set position = position - 1000 where week_id = p_week_id;

  select id into v_first from public.days
  where week_id = p_week_id and offset_days = v_offsets[1];
  update public.pages set day_id = v_first
  where week_id = p_week_id
    and (day_id is null or day_id in (select id from public.days where week_id = p_week_id
                                      and (offset_days is null or not offset_days = any (v_offsets))));
  delete from public.days where week_id = p_week_id and (offset_days is null or not offset_days = any (v_offsets));
end $$;

-- ---------------------------------------------------------------------
-- Haftayı kopyala: aynı sürümde, hedef bölümün sonuna.
-- ---------------------------------------------------------------------
create function public.copy_week(p_week_id uuid, p_target_module_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_src    public.weeks;
  v_mod    uuid;
  v_new    uuid;
  v_day    public.days;
  v_page   public.pages;
  v_nday   uuid;
  v_npage  uuid;
  v_map    jsonb := '{}';
begin
  select * into v_src from public.weeks where id = p_week_id;
  if v_src.id is null then raise exception 'Hafta bulunamadı' using errcode = 'check_violation'; end if;
  v_mod := coalesce(p_target_module_id, v_src.module_id);
  if not exists (select 1 from public.modules where id = v_mod and program_version_id = v_src.program_version_id) then
    raise exception 'Hedef bölüm bu sürümde değil' using errcode = 'check_violation';
  end if;
  insert into public.weeks (program_version_id, module_id, position, title)
  values (v_src.program_version_id, v_mod,
          (select coalesce(max(position), 0) + 1 from public.weeks where module_id = v_mod),
          case when v_src.title = '' then '' else left(v_src.title || ' (kopya)', 200) end)
  returning id into v_new;

  for v_day in select * from public.days where week_id = p_week_id order by position loop
    insert into public.days (program_version_id, week_id, position, offset_days, title)
    values (v_src.program_version_id, v_new, v_day.position, v_day.offset_days, v_day.title)
    returning id into v_nday;
    v_map := v_map || jsonb_build_object(v_day.id::text, v_nday);
  end loop;

  for v_page in select * from public.pages where week_id = p_week_id order by position loop
    insert into public.pages (program_version_id, week_id, day_id, position, title, required, hidden_by_default)
    values (v_src.program_version_id, v_new,
            case when v_page.day_id is null then null else (v_map ->> v_page.day_id::text)::uuid end,
            v_page.position, v_page.title, v_page.required, v_page.hidden_by_default)
    returning id into v_npage;
    insert into public.blocks (program_version_id, page_id, position, type, props)
    select program_version_id, v_npage, position, type, props
    from public.blocks where page_id = v_page.id;
  end loop;
  return v_new;
end $$;

-- Ekranı başka güne (ya da haftanın genel listesine) taşı: sona eklenir.
create function public.move_page_to(p_page_id uuid, p_day_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_week uuid;
begin
  select week_id into v_week from public.pages where id = p_page_id;
  if v_week is null then raise exception 'Ekran bulunamadı' using errcode = 'check_violation'; end if;
  if p_day_id is not null and not exists (select 1 from public.days where id = p_day_id and week_id = v_week) then
    raise exception 'Gün bu haftaya ait değil' using errcode = 'check_violation';
  end if;
  update public.pages set day_id = p_day_id,
    position = (select coalesce(max(position), 0) + 1 from public.pages
                where week_id = v_week and day_id is not distinct from p_day_id and id <> p_page_id)
  where id = p_page_id;
end $$;

revoke all on function public.build_program_skeleton(uuid, jsonb, integer[]) from public, anon;
revoke all on function public.set_week_days(uuid, integer[]) from public, anon;
revoke all on function public.copy_week(uuid, uuid) from public, anon;
revoke all on function public.move_page_to(uuid, uuid) from public, anon;
grant execute on function public.build_program_skeleton(uuid, jsonb, integer[]) to authenticated, service_role;
grant execute on function public.set_week_days(uuid, integer[]) to authenticated, service_role;
grant execute on function public.copy_week(uuid, uuid) to authenticated, service_role;
grant execute on function public.move_page_to(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Medya
-- ---------------------------------------------------------------------
-- Dosya sınırlarının bedelini platform öder: `media.*` yalnız genel kapsam.
alter table public.settings
  add constraint settings_media_global_only check (key not like 'media.%' or scope = 'global');

create type public.media_kind as enum ('image', 'video', 'audio');

create table public.media_assets (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind         public.media_kind not null,
  -- Depolama anahtarı: ws/<çalışma alanı>/<yıl>/<kimlik>.<uzantı>
  key          text not null unique check (key ~ '^ws/[0-9a-f-]{36}/[0-9]{4}/[0-9a-f-]{36}\.[a-z0-9]{2,5}$'),
  mime         text not null check (length(mime) <= 100),
  bytes        bigint not null check (bytes > 0),
  width        integer check (width between 1 and 20000),
  height       integer check (height between 1 and 20000),
  duration_sec integer check (duration_sec between 1 and 4 * 3600),
  name         text not null default '' check (length(name) <= 200),
  alt          text not null default '' check (length(alt) <= 300),
  status       text not null default 'pending' check (status in ('pending', 'ready')),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index media_assets_ws_idx on public.media_assets (workspace_id, kind, created_at desc);

alter table public.media_assets enable row level security;
-- Personel kendi çalışma alanının medyasını görür; adını ve açıklamasını değiştirir.
-- Ekleme ve silme yalnız aşağıdaki fonksiyonlarla (sınır ve kullanım denetimi).
create policy staff_read on public.media_assets for select to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));
create policy staff_update on public.media_assets for update to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))
  with check (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));
grant select, update (name, alt) on public.media_assets to authenticated;
grant all on public.media_assets to service_role;

-- Yüklemeye başla: yetki, tür, boyut ve çalışma alanı kotası denetlenir;
-- dosya anahtarı burada üretilir (istemci seçemez).
create function public.begin_media_upload(
  p_workspace_id uuid, p_kind public.media_kind, p_mime text, p_bytes bigint, p_name text default '',
  p_width integer default null, p_height integer default null, p_duration_sec integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ext   text;
  v_max   bigint;
  v_quota bigint;
  v_used  bigint;
  v_id    uuid := gen_random_uuid();
  v_key   text;
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Bu çalışma alanına dosya yükleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  v_ext := case
    when p_kind = 'image' and p_mime = 'image/webp' then 'webp'
    when p_kind = 'image' and p_mime = 'image/jpeg' then 'jpg'
    when p_kind = 'image' and p_mime = 'image/png' then 'png'
    when p_kind = 'video' and p_mime = 'video/mp4' then 'mp4'
    when p_kind = 'audio' and p_mime = 'audio/mpeg' then 'mp3'
    when p_kind = 'audio' and p_mime in ('audio/mp4', 'audio/x-m4a', 'audio/aac') then 'm4a'
  end;
  if v_ext is null then
    raise exception 'Bu dosya türü desteklenmiyor (%). Resim: JPG/PNG/WebP, video: MP4, ses: MP3/M4A.', p_mime
      using errcode = 'check_violation';
  end if;
  v_max := 1024 * 1024 * (internal.global_setting('media.max_' || p_kind::text || '_mb',
             (case p_kind when 'image' then '10' when 'video' then '300' else '50' end)::jsonb))::text::bigint;
  if p_bytes is null or p_bytes <= 0 or p_bytes > v_max then
    raise exception 'Dosya çok büyük: en fazla % MB', v_max / 1024 / 1024 using errcode = 'check_violation';
  end if;
  v_quota := 1024 * 1024 * (internal.global_setting('media.workspace_quota_mb', '2000'))::text::bigint;
  select coalesce(sum(bytes), 0) into v_used from public.media_assets where workspace_id = p_workspace_id;
  if v_used + p_bytes > v_quota then
    raise exception 'Medya alanınız doldu (% MB). Kullanılmayan dosyaları silin.', v_quota / 1024 / 1024
      using errcode = 'check_violation';
  end if;
  v_key := format('ws/%s/%s/%s.%s', p_workspace_id, to_char(now(), 'YYYY'), v_id, v_ext);
  insert into public.media_assets (id, workspace_id, kind, key, mime, bytes, width, height, duration_sec, name, created_by)
  values (v_id, p_workspace_id, p_kind, v_key, p_mime, p_bytes, p_width, p_height, p_duration_sec,
          left(btrim(coalesce(p_name, '')), 200), (select auth.uid()));
  return jsonb_build_object('id', v_id, 'key', v_key, 'mime', p_mime, 'bytes', p_bytes);
end $$;

-- Yükleme bitti (dosya R2'de doğrulandıktan sonra sunucu fonksiyonu çağırır).
create function public.finish_media_upload(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.media_assets set status = 'ready'
  where id = p_id and status = 'pending'
    and internal.has_ws_role(workspace_id, internal.staff_roles());
  if not found then
    raise exception 'Yükleme bulunamadı' using errcode = 'no_data_found';
  end if;
end $$;

-- Bir dosya herhangi bir sayfada kullanılıyor mu?
create function internal.media_in_use(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
                 where props ->> 'assetKey' = p_key or props ->> 'posterKey' = p_key
                    or props ->> 'captionsKey' = p_key);
$$;

-- Sil: kullanılmıyorsa kaydı siler ve anahtarı döndürür (dosyayı sunucu fonksiyonu R2'den siler).
create function public.delete_media(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.media_assets;
begin
  select * into v_row from public.media_assets where id = p_id;
  if v_row.id is null or not internal.has_ws_role(v_row.workspace_id, internal.staff_roles()) then
    raise exception 'Dosya bulunamadı' using errcode = 'no_data_found';
  end if;
  if internal.media_in_use(v_row.key) then
    raise exception 'Bu dosya bir ekranda kullanılıyor; önce ekrandan kaldırın' using errcode = 'check_violation';
  end if;
  delete from public.media_assets where id = p_id;
  return v_row.key;
end $$;

-- Kullanım özeti (panelde "x MB / y MB").
create function public.media_usage(p_workspace_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    jsonb_build_object(
      'used_bytes', (select coalesce(sum(bytes), 0) from public.media_assets where workspace_id = p_workspace_id),
      'quota_mb', (internal.global_setting('media.workspace_quota_mb', '2000'))::text::bigint)
  end;
$$;

revoke all on function public.begin_media_upload(uuid, public.media_kind, text, bigint, text, integer, integer, integer) from public, anon;
revoke all on function public.finish_media_upload(uuid) from public, anon;
revoke all on function public.delete_media(uuid) from public, anon;
revoke all on function public.media_usage(uuid) from public, anon;
grant execute on function public.begin_media_upload(uuid, public.media_kind, text, bigint, text, integer, integer, integer) to authenticated, service_role;
grant execute on function public.finish_media_upload(uuid) to authenticated, service_role;
grant execute on function public.delete_media(uuid) to authenticated, service_role;
grant execute on function public.media_usage(uuid) to authenticated, service_role;
grant execute on function internal.media_in_use(text) to authenticated, service_role;
