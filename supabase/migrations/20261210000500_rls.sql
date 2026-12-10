-- =====================================================================
-- Imustro v1 · Satır güvenliği (RLS)
--
-- İlke: her tablo RLS açık (tablo sahibi = migration rolü RLS dışında kalır;
-- güvenlik tanımlı tetikleyiciler bu sayede yazabilir); anonim kullanıcı hiçbir şey görmez; yazma
-- işlemleri çoğunlukla yöneticiye ya da yetkili fonksiyonlara açık.
-- Performans: auth.uid() her zaman (select auth.uid()) olarak yazılır,
-- Postgres bunu sorgu başına bir kez hesaplar (satır başına değil).
-- =====================================================================

-- Uzman, kendine atanmış danışanın profilini görebilir.
create function internal.expert_sees_client(p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments
    where client_id = p_client and expert_id = (select auth.uid())
  );
$$;
grant execute on function internal.expert_sees_client(uuid) to authenticated;

-- Bir kaydı kim görebilir: danışanın kendisi, atanmış uzman, yönetici.
create function internal.can_read_enrollment(p_enrollment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e
    where e.id = p_enrollment
      and (e.client_id = (select auth.uid()) or e.expert_id = (select auth.uid()))
  ) or internal.is_admin();
$$;
grant execute on function internal.can_read_enrollment(uuid) to authenticated;

-- İçerik: yayındaki sürüm herkese (giriş yapmış), taslak yalnız yöneticiye.
create function internal.version_is_readable(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.program_versions where id = p_version and status <> 'draft')
      or internal.is_admin();
$$;
grant execute on function internal.version_is_readable(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'user_roles', 'expert_titles', 'experts', 'organizations', 'projects', 'tracks',
    'programs', 'program_versions', 'modules', 'weeks', 'days', 'pages', 'blocks', 'rules',
    'settings', 'price_items', 'price_lists', 'revenue_splits', 'audit_log',
    'enrollments', 'enrollment_weeks', 'journey_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    -- Yönetici her tabloyu okur. Yazma yetkisi aşağıda tablo tablo.
    execute format(
      'create policy admin_read on public.%I for select to authenticated using (internal.is_admin())', t);
  end loop;
end $$;

-- Yönetici yazabilir (denetim kaydı ve yolculuk günlüğü hariç: onlar yalnız sistemce yazılır).
do $$
declare t text;
begin
  foreach t in array array[
    'user_roles', 'expert_titles', 'experts', 'organizations', 'projects', 'tracks',
    'programs', 'program_versions', 'modules', 'weeks', 'days', 'pages', 'blocks', 'rules',
    'settings', 'price_items', 'price_lists', 'revenue_splits', 'enrollments', 'enrollment_weeks'
  ] loop
    execute format(
      'create policy admin_write on public.%I for all to authenticated
         using (internal.is_admin()) with check (internal.is_admin())', t);
  end loop;
end $$;

-- Profil: kişi kendini okur ve günceller; uzman danışanını okur.
create policy self_read on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy self_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy expert_reads_client on public.profiles for select to authenticated
  using (internal.expert_sees_client(id));

-- Roller: kişi kendi rollerini okur (panel menüsü bunu kullanır).
create policy self_read on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()));

-- Uzmanlar: onaylı uzmanlar herkese görünür (danışan uzman seçer); uzman kendini görür.
create policy approved_read on public.experts for select to authenticated
  using (status = 'approved' or user_id = (select auth.uid()));
create policy self_update on public.experts for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
-- Uzman yalnız kendi tanıtım metnini değiştirebilir; durum, unvan ve onay
-- tarihi yalnız yöneticidedir. Sütun yetkisi yöneticiyi de kısıtlayacağı için tetikleyici.
create function internal.guard_expert_self_update() returns trigger
language plpgsql as $$
begin
  -- Sunucu tarafı (oturumsuz: service_role, migration) kısıtlanmaz.
  if (select auth.uid()) is not null and not internal.is_admin() and (to_jsonb(new) - 'bio' - 'updated_at') is distinct from (to_jsonb(old) - 'bio' - 'updated_at') then
    raise exception 'Uzman yalnız tanıtım metnini değiştirebilir' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger experts_self_update_guard before update on public.experts
  for each row execute function internal.guard_expert_self_update();

-- Herkese açık başvuru verisi.
create policy public_read on public.expert_titles for select to authenticated using (active);
create policy public_read on public.tracks        for select to authenticated using (active);
create policy public_read on public.price_items   for select to authenticated using (true);
create policy public_read on public.programs      for select to authenticated using (true);
create policy public_read on public.program_versions for select to authenticated using (status <> 'draft');

-- İçerik: yayındaki sürüm.
do $$
declare t text;
begin
  foreach t in array array['modules', 'weeks', 'days', 'pages', 'blocks'] loop
    execute format(
      'create policy published_read on public.%I for select to authenticated
         using (internal.version_is_readable(program_version_id))', t);
  end loop;
end $$;
-- Kurallar istemciye açılmaz: sunucu tarafında değerlendirilir (yalnız admin_read).

-- Fiyatlar: danışan ödeme ekranında görür. Ayarlar: istemci kendi bağlamını çözer.
-- Gelir paylaşımı oranları yalnız yöneticide (admin_read).
create policy public_read on public.price_lists for select to authenticated using (true);
create policy public_read on public.settings    for select to authenticated using (true);

-- Kayıt ve ilerleme: danışan, atanmış uzman, yönetici okur. Yazma fonksiyonlarla (Aşama 2-3).
create policy participant_read on public.enrollments for select to authenticated
  using (client_id = (select auth.uid()) or expert_id = (select auth.uid()));
create policy participant_read on public.enrollment_weeks for select to authenticated
  using (internal.can_read_enrollment(enrollment_id));
create policy participant_read on public.journey_events for select to authenticated
  using (internal.can_read_enrollment(enrollment_id));

-- Kurum ve proje: şimdilik yalnız yönetici (org_admin yetkileri Aşama 7).
