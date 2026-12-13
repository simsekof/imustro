-- =====================================================================
-- Imustro v2 · İçerik ekleme yardımcısı
--
-- add_content: ebeveynin altına sona yeni hafta / gün / sayfa ekler.
-- Sürüm kimliği ve sıra numarası ebeveynden hesaplanır (istemci bilmek
-- zorunda değil). Çağıranın yetkisiyle çalışır: RLS ve "yayınlanmış içerik
-- değişmez" kuralı aynen uygulanır.
-- =====================================================================

create function public.add_content(
  p_kind text, p_parent_id uuid, p_title text, p_day_id uuid default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_version uuid;
  v_id      uuid;
  v_title   text := btrim(coalesce(p_title, ''));
begin
  if v_title = '' or length(v_title) > 200 then
    raise exception 'Başlık 1–200 karakter olmalı' using errcode = 'check_violation';
  end if;

  if p_kind = 'week' then
    select program_version_id into v_version from public.modules where id = p_parent_id;
    if v_version is null then raise exception 'Modül bulunamadı' using errcode = 'check_violation'; end if;
    insert into public.weeks (program_version_id, module_id, position, title)
    values (v_version, p_parent_id,
            (select coalesce(max(position), 0) + 1 from public.weeks where module_id = p_parent_id), v_title)
    returning id into v_id;

  elsif p_kind = 'day' then
    select program_version_id into v_version from public.weeks where id = p_parent_id;
    if v_version is null then raise exception 'Hafta bulunamadı' using errcode = 'check_violation'; end if;
    insert into public.days (program_version_id, week_id, position, title)
    values (v_version, p_parent_id,
            (select coalesce(max(position), 0) + 1 from public.days where week_id = p_parent_id), v_title)
    returning id into v_id;

  elsif p_kind = 'page' then
    select program_version_id into v_version from public.weeks where id = p_parent_id;
    if v_version is null then raise exception 'Hafta bulunamadı' using errcode = 'check_violation'; end if;
    if p_day_id is not null and not exists (
      select 1 from public.days where id = p_day_id and week_id = p_parent_id
    ) then
      raise exception 'Gün bu haftaya ait değil' using errcode = 'check_violation';
    end if;
    insert into public.pages (program_version_id, week_id, day_id, position, title)
    values (v_version, p_parent_id, p_day_id,
            (select coalesce(max(position), 0) + 1 from public.pages
             where week_id = p_parent_id and day_id is not distinct from p_day_id), v_title)
    returning id into v_id;

  else
    raise exception 'Bilinmeyen içerik türü: %', p_kind using errcode = 'check_violation';
  end if;
  return v_id;
end $$;

revoke all on function public.add_content(text, uuid, text, uuid) from public, anon;
grant execute on function public.add_content(text, uuid, text, uuid) to authenticated, service_role;
