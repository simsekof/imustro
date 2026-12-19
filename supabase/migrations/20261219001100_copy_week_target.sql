-- Haftayı kopyala: "Nereye kopyalansın?"
--   p_target_week_id boş → kaynağın hemen arkasına yeni hafta (sonraki haftalar bir kayar)
--   dolu → aynı sürümde, hiç ekranı olmayan haftanın içine (günleri kaynağınkilerle değişir)
-- Ad: "<başlık> kopyası" (başlık boşsa "Hafta N kopyası"); boş hedefin kendi başlığı korunur.
-- Yetki bugünkü gibi RLS ile (security invoker): yalnız düzenlenebilen (taslak) sürüm yazılır.
-- Medya dosyaları çoğaltılmaz: bloklar aynı dosyayı gösterir.

drop function public.copy_week(uuid, uuid);

create function public.copy_week(p_week_id uuid, p_target_week_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_src    public.weeks;
  v_tgt    public.weeks;
  v_new    uuid;
  v_title  text;
  v_day    public.days;
  v_page   public.pages;
  v_nday   uuid;
  v_npage  uuid;
  v_map    jsonb := '{}';
begin
  select * into v_src from public.weeks where id = p_week_id;
  if v_src.id is null then raise exception 'Hafta bulunamadı' using errcode = 'check_violation'; end if;
  if not exists (select 1 from public.pages where week_id = p_week_id) then
    raise exception 'Bu haftada ekran yok; önce ekran ekleyin' using errcode = 'check_violation';
  end if;

  -- Programdaki sıra numarası (başlık boşsa ad için).
  select left(coalesce(nullif(btrim(v_src.title), ''), 'Hafta ' || n) || ' kopyası', 200) into v_title
  from (select w.id, row_number() over (order by m.position, w.position) n
        from public.weeks w join public.modules m on m.id = w.module_id
        where w.program_version_id = v_src.program_version_id) x
  where x.id = p_week_id;

  if p_target_week_id is null then
    update public.weeks set position = position + 1
    where module_id = v_src.module_id and position > v_src.position;
    insert into public.weeks (program_version_id, module_id, position, title)
    values (v_src.program_version_id, v_src.module_id, v_src.position + 1, v_title)
    returning id into v_new;
  else
    select * into v_tgt from public.weeks where id = p_target_week_id for update;
    if v_tgt.id is null or v_tgt.program_version_id <> v_src.program_version_id then
      raise exception 'Hedef hafta bu programda değil' using errcode = 'check_violation';
    end if;
    if v_tgt.id = v_src.id or exists (select 1 from public.pages where week_id = v_tgt.id) then
      raise exception 'Yalnız boş bir haftanın içine kopyalanabilir' using errcode = 'check_violation';
    end if;
    v_new := v_tgt.id;
    delete from public.days where week_id = v_new;
    if btrim(v_tgt.title) = '' then
      update public.weeks set title = v_title where id = v_new;
    end if;
  end if;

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

revoke all on function public.copy_week(uuid, uuid) from public, anon;
grant execute on function public.copy_week(uuid, uuid) to authenticated, service_role;
