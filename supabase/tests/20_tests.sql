\set ON_ERROR_STOP 1
\set A '''00000000-0000-4000-a000-00000000000a'''
\set E '''00000000-0000-4000-a000-00000000000e'''
\set C1 '''00000000-0000-4000-a000-0000000000c1'''
\set C2 '''00000000-0000-4000-a000-0000000000c2'''
\set V1 '''00000000-0000-4000-b000-000000000011'''

-- Kayıt tetikleyicisi profil ve danışan rolü üretir
select t.ok((select count(*) from public.profiles) = 12, 'her kullanıcıya profil açıldı');
select t.ok((select count(*) from public.user_roles where role = 'client') = 12, 'varsayılan rol: client');

begin; set local role service_role;
select t.ok((select count(*) from public.profiles) = 12, 'sunucu rolü (service_role) tablolara yazıp okuyabilir');
rollback;

begin; select t.as_anon();
select t.throws('select * from public.profiles', 'anonim kullanıcı profillere erişemez');
rollback;

begin; select t.as_user(:C1);
select t.ok((select count(*) from public.profiles) = 3, 'danışan kendi profilini ve kliniğinin personelini görür');
select t.ok((select count(*) from public.profiles where id = :C2) = 0, 'danışan aynı klinikteki başka danışanı görmez');
select t.ok((select count(*) from public.enrollments) = 1, 'danışan kendi kaydını görür');
select t.ok((select count(*) from public.journey_events) = 1, 'danışan kendi yolculuk günlüğünü görür');
select t.ok((select count(*) from public.blocks) = 1, 'danışan yayındaki içeriği görür');
select t.ok((select count(*) from public.rules) = 0, 'danışan kuralları göremez');
select t.ok((select count(*) from public.revenue_splits) = 0, 'danışan gelir paylaşımını göremez');
select t.ok((select count(*) from public.audit_log) = 0, 'danışan denetim kaydını göremez');
select t.throws($$insert into public.user_roles values ('00000000-0000-4000-a000-0000000000c1', 'admin')$$, 'danışan kendine yönetici rolü veremez');
select t.throws($$insert into public.journey_events (enrollment_id, type) values ('00000000-0000-4000-c000-000000000001', 'x.y')$$, 'danışan günlüğe doğrudan yazamaz');
update public.profiles set display_name = 'Deniz' where id = :C1;
select t.ok((select display_name from public.profiles where id = :C1) = 'Deniz', 'danışan kendi profilini günceller');
rollback;

begin; select t.as_user(:C1);
select t.throws($$select public.clone_program_version('00000000-0000-4000-b000-000000000011')$$, 'danışan sürüm kopyalayamaz');
rollback;

begin; select t.as_user(:C2);
select t.ok((select count(*) from public.enrollments) = 0, 'başka danışan kaydı görmez');
select t.ok((select count(*) from public.enrollment_weeks) = 0, 'başka danışan haftaları görmez');
select t.ok((select count(*) from public.profiles where id = :C1) = 0, 'başka danışanın profili görünmez');
rollback;

begin; select t.as_user(:E);
select t.ok((select count(*) from public.profiles where id = :C1) = 1, 'uzman atanmış danışanını görür');
select t.ok((select count(*) from public.profiles where id = :C2) = 0, 'uzman atanmamış danışanı görmez');
select t.ok((select count(*) from public.enrollment_weeks) = 1, 'uzman danışanının haftalarını görür');
update public.experts set bio = 'Merhaba' where user_id = :E;
select t.ok((select bio from public.experts where user_id = :E) = 'Merhaba', 'uzman tanıtım metnini günceller');
select t.throws($$update public.experts set status = 'suspended' where user_id = '00000000-0000-4000-a000-00000000000e'$$, 'uzman kendi durumunu değiştiremez');
rollback;

-- Sürümleme ve dondurma
begin; select t.as_user(:A);
select t.throws($$update public.blocks set props = '{"md":"x"}'$$, 'yayınlanmış içerik değiştirilemez');
select t.throws($$delete from public.pages$$, 'yayınlanmış sayfa silinemez');
select t.throws($$update public.program_versions set status = 'draft' where id = '00000000-0000-4000-b000-000000000011'$$, 'yayınlanmış sürüm taslağa dönemez');
select public.clone_program_version(:V1) as v2 \gset
select t.ok((select version from public.program_versions where id = :'v2') = 2, 'kopya sürüm 2 oldu');
select t.ok((select status from public.program_versions where id = :'v2') = 'draft', 'kopya taslak');
select t.ok((select count(*) from public.pages where program_version_id = :'v2') = 2, 'sayfalar kopyalandı');
select t.ok((select count(*) from public.blocks where program_version_id = :'v2') = 1, 'bloklar kopyalandı');
select t.ok((select count(*) from public.pages p join public.days d on d.id = p.day_id where p.program_version_id = :'v2' and d.program_version_id = :'v2') = 1, 'sayfa-gün bağı yeni sürüme taşındı');
select t.ok((select (actions->0->>'pageId')::uuid from public.rules where program_version_id = :'v2')
            in (select id from public.pages where program_version_id = :'v2' and hidden_by_default), 'kuraldaki sayfa kimliği yeni sürüme eşlendi');
update public.blocks set props = '{"md":"Yeni"}' where program_version_id = :'v2';
select t.ok((select props->>'md' from public.blocks where program_version_id = :V1) = 'Merhaba', 'taslak değişikliği eski sürümü etkilemez');
select t.throws($$insert into public.weeks (program_version_id, module_id, position, title) values ('$$ || :'v2' || $$', '00000000-0000-4000-b000-000000000021', 9, 'x')$$, 'başka sürümün modülüne hafta eklenemez');
select t.throws($$insert into public.enrollments (workspace_id, client_id, program_version_id, track_code, start_module_id) select '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-a000-0000000000c2', '$$ || :'v2' || $$', 'short_20', id from public.modules where program_version_id = '$$ || :'v2' || $$' limit 1$$, 'taslak sürüme kayıt yapılamaz');
select t.as_user(:C1);
select t.ok((select count(*) from public.blocks) = 1, 'danışan taslak sürümü görmez');
rollback;

-- Ayarlar, fiyatlar, denetim
begin; select t.as_user(:A);
insert into public.settings (key, scope, scope_ref, value) values ('reminders.client_nudge_day', 'track', 'short_20', '2');
select t.ok((select count(*) from public.audit_log where table_name = 'settings' and actor_id = :A) = 1, 'ayar değişikliği denetim kaydına yazıldı');
select t.throws($$update public.settings set value = '5' where scope = 'global'$$, 'yürürlükteki ayar değiştirilemez');
select t.throws($$delete from public.revenue_splits$$, 'yürürlükteki oran silinemez');
update public.revenue_splits set valid_to = now() + interval '1 day';
select t.ok((select count(*) from public.revenue_splits where valid_to is not null) = 1, 'yürürlükteki oran ileri tarihle kapatılabilir');
select t.throws($$insert into public.settings (key, scope, value) values ('reminders.x', 'track', '1')$$, 'track kapsamlı ayar kapsam kimliği ister');
rollback;

begin;
select t.throws($$update public.audit_log set action = 'x'$$, 'denetim kaydı değiştirilemez (tablo sahibi için bile)');
rollback;
begin;
select t.throws($$delete from public.journey_events$$, 'yolculuk günlüğü silinemez');
rollback;
begin;
select t.throws($$insert into public.enrollment_weeks (enrollment_id, program_version_id, week_id, seq) values ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000031', 1)$$, 'aynı sırada iki hafta olamaz');
rollback;

\echo 'TÜM VERİTABANI TESTLERİ GEÇTİ'
