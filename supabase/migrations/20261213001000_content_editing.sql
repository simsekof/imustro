-- =====================================================================
-- Imustro v2 · İçerik düzenleyicisi yardımcıları
--
-- • move_content: bir modülü/haftayı/günü/sayfayı/bloğu kardeşleri arasında
--   bir yukarı ya da aşağı taşır. Yer değiştirme TEK işlemde olur (sıra
--   benzersizliği işlem sonunda denetlenir). Çağıranın yetkisiyle çalışır:
--   RLS ve "yayınlanmış içerik değişmez" kuralı aynen uygulanır.
-- • publish_program_version: taslağı yayınlar, önceki yayındaki sürümü
--   arşivler. Süren kayıtlar kendi sürümünde kalır (dondurulmuş sürümler).
-- =====================================================================

create function public.move_content(p_kind text, p_id uuid, p_delta integer) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_table  text;
  v_parent text;
  v_pid    uuid;
  v_pos    integer;
  v_other  uuid;
  v_opos   integer;
begin
  if p_delta not in (-1, 1) then
    raise exception 'Taşıma yalnız bir adım yukarı ya da aşağı olur' using errcode = 'check_violation';
  end if;
  select t, c into v_table, v_parent from (values
    ('module', 'modules', 'program_version_id'),
    ('week',   'weeks',   'module_id'),
    ('day',    'days',    'week_id'),
    ('page',   'pages',   'week_id'),
    ('block',  'blocks',  'page_id')
  ) as k(kind, t, c) where k.kind = p_kind;
  if v_table is null then raise exception 'Bilinmeyen içerik türü: %', p_kind using errcode = 'check_violation'; end if;

  execute format('select %I, position from public.%I where id = $1', v_parent, v_table)
    into v_pid, v_pos using p_id;
  if v_pid is null then raise exception 'İçerik bulunamadı' using errcode = 'check_violation'; end if;

  -- Sayfalar aynı gün içinde (ya da ikisi de haftaya bağlıyken) yer değiştirir.
  if p_kind = 'page' then
    execute format(
      'select id, position from public.pages where week_id = $1 and day_id is not distinct from
         (select day_id from public.pages where id = $2) and position %s $3 order by position %s limit 1',
      case when p_delta < 0 then '<' else '>' end, case when p_delta < 0 then 'desc' else 'asc' end)
      into v_other, v_opos using v_pid, p_id, v_pos;
  else
    execute format(
      'select id, position from public.%I where %I = $1 and position %s $2 order by position %s limit 1',
      v_table, v_parent, case when p_delta < 0 then '<' else '>' end, case when p_delta < 0 then 'desc' else 'asc' end)
      into v_other, v_opos using v_pid, v_pos;
  end if;
  if v_other is null then return; end if;  -- zaten başta/sonda

  execute format('update public.%I set position = $1 where id = $2', v_table) using v_opos, p_id;
  execute format('update public.%I set position = $1 where id = $2', v_table) using v_pos, v_other;
end $$;

create function public.publish_program_version(p_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_prog uuid;
begin
  select program_id into v_prog from public.program_versions where id = p_version_id and status = 'draft';
  if v_prog is null then raise exception 'Yayınlanacak taslak bulunamadı' using errcode = 'check_violation'; end if;
  if (select auth.uid()) is not null and not internal.can_edit_version(p_version_id) then
    raise exception 'Bu programı yayınlama yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.pages where program_version_id = p_version_id) then
    raise exception 'Boş program yayınlanamaz: en az bir sayfa ekleyin' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.pages p where p.program_version_id = p_version_id
             and not exists (select 1 from public.blocks b where b.page_id = p.id)) then
    raise exception 'İçeriği olmayan sayfa var: her sayfaya en az bir blok ekleyin' using errcode = 'check_violation';
  end if;
  update public.program_versions set status = 'archived' where program_id = v_prog and status = 'published';
  update public.program_versions set status = 'published' where id = p_version_id;
end $$;

-- Yayındaki (yoksa en son) sürümden yeni taslak; taslak zaten varsa onu döndürür.
create function public.new_program_draft(p_program_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ws  uuid;
  v_id  uuid;
  v_src uuid;
begin
  select workspace_id into v_ws from public.programs where id = p_program_id;
  if v_ws is null then raise exception 'Program bulunamadı' using errcode = 'check_violation'; end if;
  if (select auth.uid()) is not null and not internal.has_ws_role(v_ws, internal.staff_roles()) then
    raise exception 'Bu programı düzenleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  select id into v_id from public.program_versions where program_id = p_program_id and status = 'draft'
  order by version desc limit 1;
  if v_id is not null then return v_id; end if;
  select id into v_src from public.program_versions where program_id = p_program_id
  order by (status = 'published') desc, version desc limit 1;
  if v_src is null then
    insert into public.program_versions (program_id, version) values (p_program_id, 1) returning id into v_id;
    return v_id;
  end if;
  return public.clone_program_version(v_src);
end $$;

revoke all on function public.move_content(text, uuid, integer) from public, anon;
revoke all on function public.publish_program_version(uuid) from public, anon;
revoke all on function public.new_program_draft(uuid) from public, anon;
grant execute on function public.move_content(text, uuid, integer) to authenticated, service_role;
grant execute on function public.publish_program_version(uuid) to authenticated, service_role;
grant execute on function public.new_program_draft(uuid) to authenticated, service_role;
