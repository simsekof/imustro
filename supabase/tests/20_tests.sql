\set ON_ERROR_STOP 1
\set P  '''00000000-0000-4000-a000-00000000000a'''
\set OA '''00000000-0000-4000-a000-0000000000a1'''
\set AA '''00000000-0000-4000-a000-0000000000a2'''
\set E  '''00000000-0000-4000-a000-0000000000e1'''
\set C1 '''00000000-0000-4000-a000-0000000000c1'''
\set C2 '''00000000-0000-4000-a000-0000000000c2'''
\set OB '''00000000-0000-4000-a000-0000000000b1'''
\set C3 '''00000000-0000-4000-a000-0000000000c3'''
\set C4 '''00000000-0000-4000-a000-0000000000c4'''
\set WA '''00000000-0000-4000-d000-00000000000a'''
\set WB '''00000000-0000-4000-d000-00000000000b'''
\set V1 '''00000000-0000-4000-b000-000000000011'''
\set IV '''00000000-0000-4000-f000-000000000011'''
\set ASG '''00000000-0000-4000-c000-0000000000a1'''
\set ANS '''{"q1":2,"q2":1,"q3":[1,4],"q4":7,"q5":"iyi"}'''

-- ===================== Kimlik ve temel erişim =====================
select t.ok((select count(*) from public.profiles) = 9, 'her kullanıcıya profil açıldı');
select t.ok((select count(*) from public.workspace_members where user_id = :C4) = 0, 'yeni kullanıcının hiçbir alanda rolü yok');

begin; set local role service_role;
select t.ok((select count(*) from public.profiles) = 9, 'sunucu rolü (service_role) tablolara erişir');
rollback;

begin; select t.as_anon();
select t.throws('select * from public.profiles', 'anonim kullanıcı profillere erişemez');
select t.throws('select * from public.workspaces', 'anonim kullanıcı çalışma alanlarını göremez');
select t.ok((public.workspace_public_info('klinik-a') ->> 'primaryColor') = '#224466', 'anonim davet sayfası marka bilgisini okur');
select t.ok(public.workspace_public_info('yok-boyle') is null, 'olmayan adres boş döner');
rollback;

-- ===================== Kiracı ayrımı: danışan =====================
begin; select t.as_user(:C1);
select t.ok((select count(*) from public.workspaces) = 1, 'danışan yalnız kendi kliniğini görür');
select t.ok((select display_name from public.workspace_branding) = 'Klinik A', 'danışan kliniğinin markasını görür');
select t.ok((select count(*) from public.profiles where id = :C2) = 0, 'danışan diğer danışanı görmez');
select t.ok((select count(*) from public.profiles where id in (:E, :OA)) = 2, 'danışan kliniğin personelini görür');
select t.ok((select count(*) from public.profiles where id = :C3) = 0, 'danışan başka kliniğin danışanını görmez');
select t.ok((select count(*) from public.workspace_members where role = 'client') = 1, 'danışan üyelikte yalnız kendini görür');
select t.ok((select count(*) from public.enrollments) = 1, 'danışan kendi kaydını görür');
select t.ok((select count(*) from public.journey_events) = 1, 'danışan kendi yolculuk günlüğünü görür');
select t.ok((select count(*) from public.blocks) = 1, 'danışan kayıtlı olduğu kütüphane içeriğini görür');
select t.ok((select count(*) from public.rules) = 0, 'danışan kuralları göremez');
select t.ok((select count(*) from public.programs where id = '00000000-0000-4000-b000-0000000000b1') = 0, 'danışan başka kliniğin programını görmez');
select t.ok((select count(*) from public.instrument_versions where id = '00000000-0000-4000-f000-0000000000b2') = 0, 'danışan başka kliniğin ölçeğini görmez');
select t.ok((select count(*) from public.settings where workspace_id = :WB) = 0, 'danışan başka kliniğin ayarını görmez');
select t.ok((select count(*) from public.revenue_splits) = 0, 'danışan gelir paylaşımını göremez');
select t.ok((select count(*) from public.audit_log) = 0, 'danışan denetim kaydını göremez');
select t.throws($$insert into public.workspace_members values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', 'admin')$$, 'danışan kendine yönetici rolü veremez');
select t.throws($$insert into public.platform_admins values ('00000000-0000-4000-a000-0000000000c1')$$, 'danışan kendini platform yöneticisi yapamaz');
select t.throws($$insert into public.journey_events (enrollment_id, type) values ('00000000-0000-4000-c000-000000000001', 'x.y')$$, 'danışan günlüğe doğrudan yazamaz');
select t.throws($$insert into public.programs (workspace_id, code, name) values ('00000000-0000-4000-d000-00000000000a', 'x1', 'x')$$, 'danışan içerik üretemez');
select t.throws($$select public.clone_program_version('00000000-0000-4000-b000-000000000011')$$, 'danışan sürüm kopyalayamaz');
update public.profiles set display_name = 'Deniz' where id = :C1;
select t.ok((select display_name from public.profiles where id = :C1) = 'Deniz', 'danışan kendi profilini günceller');
rollback;

-- ===================== Uzman =====================
begin; select t.as_user(:E);
select t.ok((select count(*) from public.profiles where id = :C1) = 1, 'uzman atanmış danışanını görür');
select t.ok((select count(*) from public.profiles where id = :C2) = 0, 'uzman atanmamış danışanı görmez');
select t.ok((select count(*) from public.enrollment_weeks) = 1, 'uzman danışanının haftalarını görür');
select t.ok((select count(*) from public.programs where visibility = 'library') = 1, 'uzman ortak kütüphaneyi görür');
update public.experts set bio = 'Merhaba' where user_id = :E;
select t.ok((select bio from public.experts where user_id = :E) = 'Merhaba', 'uzman tanıtım metnini günceller');
rollback;

begin; select t.as_user(:E);
select t.throws($$update public.experts set verified_at = now() where user_id = '00000000-0000-4000-a000-0000000000e1'$$, 'uzman doğrulama tarihini değiştiremez');
select public.set_my_setting(:WA, 'sessions.offers_intake', 'false');
select t.ok((select count(*) from public.settings where scope = 'expert') = 1, 'uzman kendi tercihini ayarlar');
select t.throws($$insert into public.settings (key, scope, workspace_id, scope_ref, value) values ('sessions.offers_intake', 'expert', '00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000e1', 'true')$$, 'uzman ayar tablosuna doğrudan yazamaz');
select t.throws($$insert into public.settings (key, scope, workspace_id, value) values ('reminders.client_nudge_day', 'workspace', '00000000-0000-4000-d000-00000000000a', '2')$$, 'uzman klinik ayarını değiştiremez');
select t.throws($$insert into public.settings (key, scope, workspace_id, scope_ref, value) values ('sessions.offers_intake', 'expert', '00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000a1', 'true')$$, 'uzman başkasının tercihini yazamaz');
rollback;

-- ===================== Klinik yöneticisi ve kiracı ayrımı =====================
begin; select t.as_user(:OA);
select t.ok((select count(*) from public.workspace_members where workspace_id = :WA) = 5, 'sahip kliniğinin tüm üyelerini görür');
select t.ok((select count(*) from public.profiles where id = :C3) = 0, 'sahip başka kliniğin danışanını görmez');
select t.ok((select count(*) from public.programs where workspace_id = :WB) = 0, 'sahip başka kliniğin programını görmez');
select t.ok((select count(*) from public.instruments where workspace_id = :WB) = 0, 'sahip başka kliniğin ölçeğini görmez');
select t.throws($$update public.workspaces set plan_code = 'pro' where id = '00000000-0000-4000-d000-00000000000a'$$, 'klinik kendi paketini değiştiremez');
update public.workspace_branding set primary_color = '#112233' where workspace_id = :WA;
select t.ok((select primary_color from public.workspace_branding where workspace_id = :WA) = '#112233', 'sahip marka rengini değiştirir');
select t.throws($$update public.programs set visibility = 'library' where id = '00000000-0000-4000-b000-0000000000a1'$$, 'klinik ortak kütüphaneye yayın yapamaz');
select t.throws($$select public.copy_program_to_workspace('00000000-0000-4000-b000-0000000000b2', '00000000-0000-4000-d000-00000000000a')$$, 'başka kliniğin özel programı kopyalanamaz');
select t.throws($$delete from public.workspace_members where user_id = '00000000-0000-4000-a000-0000000000a1'$$, 'son sahip ayrılamaz');
rollback;

begin; select t.as_user(:AA);
select t.throws($$insert into public.workspace_members values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c2', 'owner')$$, 'yönetici sahip ekleyemez');
insert into public.workspace_members values (:WA, :C4, 'client', 'active', now());
select t.ok((select count(*) from public.workspace_members where user_id = :C4) = 1, 'yönetici danışan ekleyebilir');
rollback;

begin; select t.as_user(:OB);
select t.ok((select count(*) from public.enrollments) = 0, 'B sahibi A kayıtlarını görmez');
select t.ok((select count(*) from public.workspace_branding) = 1, 'B sahibi yalnız kendi markasını görür');
select public.copy_program_to_workspace(:V1, :WB) as cv \gset
select t.ok((select p.workspace_id from public.program_versions v join public.programs p on p.id = v.program_id where v.id = :'cv') = :WB::uuid, 'kütüphaneden kliniğe kopya alındı');
select t.ok((select status from public.program_versions where id = :'cv') = 'draft', 'kopya düzenlenebilir taslak');
select t.ok((select visibility from public.programs p join public.program_versions v on v.program_id = p.id where v.id = :'cv') = 'private', 'kopya klinik içinde özel');
select t.ok((select count(*) from public.blocks where program_version_id = :'cv') = 1, 'kopyanın içeriği geldi');
update public.blocks set props = '{"md":"B için"}' where program_version_id = :'cv';
select t.ok((select count(*) from public.blocks where props ->> 'md' = 'B için') = 1, 'klinik kopyasını düzenler');
select t.as_user(:OA);
select t.ok((select count(*) from public.programs where workspace_id = :WB) = 0, 'A, B nin kopyasını görmez');
rollback;

-- ===================== Davet ve klinik açma =====================
begin; select t.as_user(:C4);
select public.redeem_invite('daveta2345') as w \gset
select t.ok(:'w' = :WA, 'davet koduyla kliniğe katılır');
select t.ok((select count(*) from public.workspaces) = 1, 'katıldığı kliniği görür');
select t.throws($$select public.redeem_invite('ESKIKOD234')$$, 'süresi dolmuş kod kullanılamaz');
rollback;
begin; select t.as_user(:C4);
select public.redeem_invite('DAVETA2345');
select t.as_user(:C3);
select t.throws($$select public.redeem_invite('DAVETA2345')$$, 'kullanım sınırı dolan kod reddedilir');
rollback;
begin; select t.as_user(:C4);
select t.throws($$select public.create_workspace('solo', 'davetsiz', 'Davetsiz')$$, 'davetsiz çalışma alanı açılamaz');
reset role;
select internal.create_workspace('solo', 'deniz-psikolog', 'Deniz Psikoloji') as nw \gset
select t.as_user(:C4);
select t.ok((select count(*) from public.workspace_members where workspace_id = :'nw' and role in ('owner', 'expert')) = 2, 'tek uzman alanı açan kişi sahip ve uzman olur');
select t.throws($$select public.create_workspace('platform', 'sahte-platform', 'X')$$, 'kimse platform alanı açamaz');
select t.throws($$select public.create_workspace('clinic', 'admin', 'X')$$, 'ayrılmış adres kullanılamaz');
rollback;

-- ===================== Ölçme araçları =====================
begin; select t.as_user(:C1);
select public.submit_assessment(:IV, :ANS::jsonb, :ASG) as r \gset
select t.ok((:'r'::jsonb #>> '{scores,total}')::numeric = 16, 'toplam puan: ters madde ve çoklu seçimle 16');
select t.ok((:'r'::jsonb #>> '{scores,subscales,kaygi}')::numeric = 2, 'alt ölçek ortalaması 2');
select t.ok((:'r'::jsonb #>> '{scores,bands,total,label}') = 'Yüksek', 'toplam puan aralığı: Yüksek');
select t.ok((:'r'::jsonb #>> '{scores,bands,kaygi,label}') = 'Belirgin', 'alt ölçek aralığı: Belirgin');
select t.ok((select status from public.assignments where id = :ASG) = 'completed', 'tek seferlik atama tamamlandı');
select t.ok((select count(*) from public.journey_events where type = 'assessment.completed') = 1, 'ölçüm yolculuk günlüğüne yazıldı');
select t.ok((select payload ? 'scores' from public.journey_events where type = 'assessment.completed') = false, 'günlükte puan tutulmaz (danışan günlüğü okuyabilir)');
select t.ok((select count(*) from public.assessment_responses) = 0, 'danışan yanıt tablosunu doğrudan okuyamaz');
select t.ok((select scores ->> 'total' from public.my_assessment_results()) = '16', 'izinli atamada danışan puanını görür');
select t.as_user(:E);
update public.assignments set show_scores = false where id = :ASG;
select t.as_user(:C1);
select t.ok((select scores is null and not scores_visible from public.my_assessment_results()), 'uzman gizleyince danışan puanı göremez');
reset role;
select t.throws($$update public.assessment_responses set scores = '{}'$$, 'yanıt sonradan değiştirilemez (tablo sahibi için bile)');
rollback;

begin; select t.as_user(:C1);
select t.throws($$select public.submit_assessment('00000000-0000-4000-f000-000000000011', '{"q1":2}', null, '00000000-0000-4000-c000-000000000001')$$, 'zorunlu soru boş bırakılamaz');
select t.throws($$select public.submit_assessment('00000000-0000-4000-f000-000000000011', '{"q1":9,"q2":1,"q4":1}', null, '00000000-0000-4000-c000-000000000001')$$, 'listede olmayan seçenek reddedilir');
select t.throws($$select public.submit_assessment('00000000-0000-4000-f000-000000000011', '{"q1":1,"q2":1,"q4":11}', null, '00000000-0000-4000-c000-000000000001')$$, 'aralık dışı sayı reddedilir');
select t.throws($$select public.submit_assessment('00000000-0000-4000-f000-0000000000b2', '{"x":1}', null, null, '00000000-0000-4000-d000-00000000000a')$$, 'başka kliniğin ölçeği doldurulamaz');
select t.throws($$insert into public.assessment_responses (workspace_id, client_id, instrument_version_id, instrument_id, answers, scores) values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-f000-000000000011', '00000000-0000-4000-f000-000000000001', '{}', '{"total":0}')$$, 'danışan puanı doğrudan yazamaz');
-- İkinci ölçüm: gelişim
select public.submit_assessment(:IV, '{"q1":0,"q2":3,"q4":2}'::jsonb, null, '00000000-0000-4000-c000-000000000001') as r2 \gset
select t.ok((:'r2'::jsonb -> 'scores') = 'null'::jsonb and (:'r2'::jsonb ->> 'scoresVisible') = 'false', 'atamasız ölçümde puan danışana dönmez (varsayılan gizli)');
select t.as_user(:E);
select (select scores from public.assessment_responses where id = (:'r2'::jsonb ->> 'responseId')::uuid) as s2 \gset
select t.ok((:'s2'::jsonb ->> 'total')::numeric = 2, 'ikinci ölçüm: boş isteğe bağlı soru puanı düşürmez (2)');
select t.ok((:'s2'::jsonb #>> '{bands,total,label}') = 'Düşük', 'ikinci ölçüm aralığı: Düşük');
select t.ok((select count(*) from public.assessment_responses where client_id = :C1) = 1, 'uzman danışanının ölçüm geçmişini görür');
select t.as_user(:OA);
select t.ok((select count(*) from public.assessment_responses) = 1, 'klinik sahibi kliniğindeki yanıtları görür');
select t.as_user(:OB);
select t.ok((select count(*) from public.assessment_responses) = 0, 'başka klinik yanıtları göremez');
select t.as_user(:C2);
select t.ok((select count(*) from public.assessment_responses) = 0, 'başka danışan yanıtları göremez');
select t.as_user(:P);
select t.ok((select count(*) from public.assessment_responses) = 0, 'KVKK: platform yöneticisi klinik yanıtlarını göremez');
select t.ok((select count(*) from public.enrollments) = 0, 'KVKK: platform yöneticisi klinik kayıtlarını göremez');
select t.ok((select count(*) from public.journey_events) = 0, 'KVKK: platform yöneticisi danışan yolculuğunu göremez');
select t.ok((select count(*) from public.assignments) = 0, 'KVKK: platform yöneticisi atamaları göremez');
select t.ok((select count(*) from public.audit_log where table_name in ('enrollments', 'assignments')) = 0, 'KVKK: denetim kaydından bakım verisi sızmaz');
select t.ok((select count(*) from public.workspaces) >= 3, 'platform yöneticisi çalışma alanlarını görür');
rollback;

-- ===================== Ölçek kopyalama, taslak, yayın =====================
begin; select t.as_user(:OA);
select public.copy_instrument_to_workspace(:IV, :WA) as cv \gset
select t.ok((select i.workspace_id = :WA and i.visibility = 'private' and i.source_version_id = :IV
             from public.instrument_versions v join public.instruments i on i.id = v.instrument_id where v.id = :'cv'),
            'kütüphane ölçeği kliniğe özel kopya olarak gelir (köken izi var)');
select t.ok((select definition from public.instrument_versions where id = :'cv') =
            (select definition from public.instrument_versions where id = :IV), 'kopyanın soruları kaynakla aynı');
select (select instrument_id from public.instrument_versions where id = :'cv') as ci \gset
select t.ok(public.new_instrument_draft(:'ci') = :'cv'::uuid, 'taslak varken yeni taslak açılmaz, var olan döner');
select public.publish_instrument_version(:'cv');
insert into public.assignments (workspace_id, client_id, expert_id, instrument_version_id, schedule)
  values (:WA, :C1, :E, :'cv', '{"type":"recurring","everyDays":7,"times":3}') returning id as ca \gset
select public.new_instrument_draft(:'ci') as cv2 \gset
select t.ok((select version from public.instrument_versions where id = :'cv2') = 2, 'yayından sonra yeni taslak 2. sürüm olur');
update public.instrument_versions set definition = jsonb_set(definition, '{items,0,text}', '"Gergin (yeni)"') where id = :'cv2';
select public.publish_instrument_version(:'cv2');
select t.ok((select status from public.instrument_versions where id = :'cv') = 'archived', 'yeni sürüm yayınlanınca eski sürüm arşivlenir');
select t.ok((select count(*) from public.instrument_versions where instrument_id = :'ci' and status = 'published') = 1, 'tek yayındaki sürüm');
select t.as_user(:C1);
select t.ok((public.submit_assessment(:'cv', :ANS::jsonb, :'ca') ->> 'responseId') is not null, 'süren atama arşiv sürümle tamamlanabilir');
select t.throws(format($$select public.submit_assessment(%L, '{"q1":1,"q2":1,"q4":1}', null, null, %L)$$, :'cv', :WA), 'atamasız ölçüm arşiv sürümle yapılamaz');
select t.as_user(:OB);
select t.throws(format($$select public.copy_instrument_to_workspace(%L, '00000000-0000-4000-d000-00000000000b')$$, :'cv'), 'başka kliniğin ölçeği kopyalanamaz');
select t.throws(format($$select public.new_instrument_draft(%L)$$, :'ci'), 'başka kliniğin ölçeğinde taslak açılamaz');
select t.throws(format($$select public.publish_instrument_version(%L)$$, :'cv2'), 'başka kliniğin ölçeği yayınlanamaz');
reset role;
update public.instruments set copyable = false where id = '00000000-0000-4000-f000-000000000001';
select t.as_user(:OA);
select t.throws($$select public.copy_instrument_to_workspace('00000000-0000-4000-f000-000000000011', '00000000-0000-4000-d000-00000000000a')$$, 'lisanslı (kopyalanamaz) kütüphane ölçeği kopyalanamaz');
rollback;

-- ===================== İçerik düzenleyicisi =====================
begin; select t.as_user(:OA);
select public.copy_program_to_workspace('00000000-0000-4000-b000-000000000011', :WA) as pv \gset
select (select id from public.modules where program_version_id = :'pv' and position = 2) as m2 \gset
select public.move_content('module', :'m2', -1);
select t.ok((select position from public.modules where id = :'m2') = 1, 'modül bir yukarı taşındı (tek işlemde yer değiştirme)');
select t.ok((select count(distinct position) from public.modules where program_version_id = :'pv') = 2, 'sıra numaraları çakışmadı');
select public.move_content('module', :'m2', -1);
select t.ok((select position from public.modules where id = :'m2') = 1, 'en baştaki öğe yukarı taşınınca yerinde kalır');
select t.throws($$select public.move_content('tablo', gen_random_uuid(), 1)$$, 'bilinmeyen içerik türü reddedilir');
select t.throws(format($$select public.publish_program_version(%L)$$, :'pv'), 'içeriği olmayan sayfa varken yayınlanamaz');
insert into public.blocks (program_version_id, page_id, position, type, props)
  select :'pv', id, 1, 'text', '{"md":"Ek"}' from public.pages p
  where p.program_version_id = :'pv' and not exists (select 1 from public.blocks b where b.page_id = p.id);
select public.publish_program_version(:'pv');
select t.ok((select status from public.program_versions where id = :'pv') = 'published', 'kliniğin kopyası yayınlandı');
select t.throws(format($$select public.move_content('module', %L, 1)$$, :'m2'), 'yayınlanmış sürümde sıra değişmez');
select (select program_id from public.program_versions where id = :'pv') as prog \gset
select public.new_program_draft(:'prog') as pv2 \gset
select t.ok(public.new_program_draft(:'prog') = :'pv2'::uuid, 'taslak varken ikinci taslak açılmaz');
select t.ok((select count(*) from public.pages where program_version_id = :'pv2') =
            (select count(*) from public.pages where program_version_id = :'pv'), 'yeni taslak yayındaki sürümün kopyası');
select public.publish_program_version(:'pv2');
select t.ok((select status from public.program_versions where id = :'pv') = 'archived', 'yeni sürüm yayınlanınca eskisi arşive gider');
select t.as_user(:OB);
select t.throws(format($$select public.publish_program_version(%L)$$, :'pv2'), 'başka klinik yayınlayamaz');
select t.throws(format($$select public.new_program_draft(%L)$$, :'prog'), 'başka klinik taslak açamaz');
rollback;

-- ===================== İçerik ekleme =====================
begin; select t.as_user(:OA);
select public.copy_program_to_workspace('00000000-0000-4000-b000-000000000011', :WA) as pv \gset
select (select id from public.modules where program_version_id = :'pv' order by position limit 1) as m1 \gset
select public.add_content('week', :'m1', 'Yeni hafta') as wk \gset
select t.ok((select position from public.weeks where id = :'wk') =
            (select max(position) from public.weeks where module_id = :'m1'), 'hafta modülün sonuna eklendi');
select t.ok((select program_version_id from public.weeks where id = :'wk') = :'pv'::uuid, 'sürüm ebeveynden alındı');
select public.add_content('day', :'wk', '1. gün') as d1 \gset
select public.add_content('page', :'wk', 'Haftalık sayfa') as p0 \gset
select public.add_content('page', :'wk', 'Gün sayfası', :'d1') as p1 \gset
select public.add_content('page', :'wk', 'Gün sayfası 2', :'d1') as p2 \gset
select t.ok((select position from public.pages where id = :'p2') = 2, 'gün içindeki sayfa sırası ayrı sayılır');
select t.ok((select day_id from public.pages where id = :'p1') = :'d1'::uuid, 'sayfa güne bağlandı');
select t.throws($$select public.add_content('page', (select id from public.weeks limit 1), 'x', gen_random_uuid())$$, 'başka haftanın günü kullanılamaz');
select t.throws(format($$select public.add_content('week', %L, '   ')$$, :'m1'), 'boş başlık reddedilir');
select t.throws(format($$select public.add_content('block', %L, 'x')$$, :'wk'), 'bilinmeyen tür reddedilir');
select t.throws($$select public.add_content('week', '00000000-0000-4000-b000-000000000021', 'x')$$, 'yayınlanmış sürüme hafta eklenemez');
select t.as_user(:OB);
select t.throws(format($$select public.add_content('week', %L, 'x')$$, :'m1'), 'başka klinik içerik ekleyemez');
rollback;

-- ===================== Ekip ekranı =====================
begin; select t.as_user(:OA);
select t.ok((select count(*) from public.team_overview(:WA) where email like '%@test.invalid') >= 3, 'klinik sahibi ekibini e-postasıyla görür');
select t.as_user(:E);
select t.throws($$select * from public.team_overview('00000000-0000-4000-d000-00000000000a')$$, 'uzman ekip listesini (e-postalar) göremez');
select t.as_user(:OB);
select t.throws($$select * from public.team_overview('00000000-0000-4000-d000-00000000000a')$$, 'başka klinik ekip listesini göremez');
rollback;

begin; select t.as_user(:OA);
insert into public.instruments (id, workspace_id, code, name) values ('00000000-0000-4000-f000-0000000000a1', :WA, 'a_olcek', 'A ölçeği');
insert into public.instrument_versions (id, instrument_id, version, definition) values
  ('00000000-0000-4000-f000-0000000000a2', '00000000-0000-4000-f000-0000000000a1', 1, '{"items":[{"id":"a","type":"single_choice","options":[{"value":1,"label":"x"}]}]}');
select t.throws($$update public.instrument_versions set status = 'published' where id = '00000000-0000-4000-f000-0000000000a2'$$, 'tek seçenekli soru yayınlanamaz (doğrulama)');
update public.instrument_versions set definition = '{"items":[{"id":"a","type":"single_choice","options":[{"value":0,"label":"Hayır"},{"value":1,"label":"Evet"}]}]}' where id = '00000000-0000-4000-f000-0000000000a2';
update public.instrument_versions set status = 'published' where id = '00000000-0000-4000-f000-0000000000a2';
select t.ok((select status from public.instrument_versions where id = '00000000-0000-4000-f000-0000000000a2') = 'published', 'klinik kendi ölçeğini yayınlar');
select t.throws($$update public.instrument_versions set definition = '{"items":[]}' where id = '00000000-0000-4000-f000-0000000000a2'$$, 'yayınlanmış ölçek değiştirilemez');
select t.throws($$insert into public.instruments (workspace_id, code, name, visibility) values ('00000000-0000-4000-d000-00000000000a', 'kut', 'x', 'library')$$, 'klinik kütüphaneye ölçek koyamaz');
insert into public.assignments (workspace_id, client_id, expert_id, instrument_version_id, schedule)
  values (:WA, :C2, :E, '00000000-0000-4000-f000-0000000000a2', '{"type":"recurring","everyDays":7,"times":4}');
select t.ok((select count(*) from public.assignments where client_id = :C2) = 1, 'klinik danışana tekrarlı ölçek atar');
select t.throws($$insert into public.assignments (workspace_id, client_id, instrument_version_id) values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c3', '00000000-0000-4000-f000-0000000000a2')$$, 'başka kliniğin danışanına atama yapılamaz');
select t.throws($$insert into public.assignments (workspace_id, client_id, instrument_version_id) values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c2', '00000000-0000-4000-f000-0000000000b2')$$, 'başka kliniğin ölçeği atanamaz');
insert into public.assignments (workspace_id, client_id, program_version_id) values (:WA, :C2, '00000000-0000-4000-b000-0000000000a2');
select t.ok((select count(*) from public.assignments where program_version_id is not null) = 1, 'klinik tek seferlik egzersiz atar');
rollback;

-- ===================== Sürümleme ve dondurma =====================
begin; select t.as_user(:P);
select t.throws($$update public.blocks set props = '{"md":"x"}'$$, 'yayınlanmış içerik değiştirilemez');
select t.throws($$delete from public.pages where program_version_id = '00000000-0000-4000-b000-000000000011'$$, 'yayınlanmış sayfa silinemez');
select t.throws($$update public.program_versions set status = 'draft' where id = '00000000-0000-4000-b000-000000000011'$$, 'yayınlanmış sürüm taslağa dönemez');
select public.clone_program_version(:V1) as v2 \gset
select t.ok((select version from public.program_versions where id = :'v2') = 2, 'kopya sürüm 2 oldu');
select t.ok((select count(*) from public.pages where program_version_id = :'v2') = 2, 'sayfalar kopyalandı');
select t.ok((select (actions->0->>'pageId')::uuid from public.rules where program_version_id = :'v2')
            in (select id from public.pages where program_version_id = :'v2' and hidden_by_default), 'kuraldaki sayfa kimliği yeni sürüme eşlendi');
update public.blocks set props = '{"md":"Yeni"}' where program_version_id = :'v2';
select t.ok((select props->>'md' from public.blocks where program_version_id = :V1) = 'Merhaba', 'taslak değişikliği eski sürümü etkilemez');
select t.throws($$insert into public.weeks (program_version_id, module_id, position, title) values ('$$ || :'v2' || $$', '00000000-0000-4000-b000-000000000021', 9, 'x')$$, 'başka sürümün modülüne hafta eklenemez');
select t.as_user(:C1);
select t.ok((select count(*) from public.blocks) = 1, 'danışan taslak sürümü görmez');
rollback;

-- ===================== Kayıt bütünlüğü =====================
begin;
select t.throws($$insert into public.enrollments (workspace_id, client_id, program_version_id, track_id, start_module_id) values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c3', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-e000-000000000020', '00000000-0000-4000-b000-000000000021')$$, 'başka kliniğin danışanı kaydedilemez');
select t.throws($$insert into public.enrollments (workspace_id, client_id, program_version_id, track_id, start_module_id) values ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c2', '00000000-0000-4000-b000-0000000000a2', '00000000-0000-4000-e000-000000000020', '00000000-0000-4000-b000-0000000000a3')$$, 'egzersiz programına kayıt yapılmaz (atanır)');
select t.throws($$insert into public.enrollments (workspace_id, client_id, program_version_id, track_id, start_module_id) values ('00000000-0000-4000-d000-00000000000b', '00000000-0000-4000-a000-0000000000c3', '00000000-0000-4000-b000-0000000000b2', '00000000-0000-4000-e000-000000000020', '00000000-0000-4000-b000-000000000021')$$, 'taslak sürüme kayıt yapılamaz');
rollback;

-- ===================== Ayarlar, fiyatlar, denetim =====================
begin; select t.as_user(:OA);
insert into public.settings (key, scope, workspace_id, value) values ('reminders.client_nudge_day', 'workspace', :WA, '2');
select t.ok((select count(*) from public.audit_log where table_name = 'settings' and workspace_id = :WA) = 1, 'ayar değişikliği kliniğin denetim kaydına yazıldı');
select t.ok((select count(*) from public.audit_log where workspace_id = :WB) = 0, 'klinik başkasının denetim kaydını görmez');
rollback;
begin; select t.as_user(:P);
select t.throws($$update public.settings set value = '5' where scope = 'global'$$, 'yürürlükteki ayar değiştirilemez');
select t.throws($$delete from public.revenue_splits$$, 'yürürlükteki oran silinemez');
update public.revenue_splits set valid_to = now() + interval '1 day';
select t.ok((select count(*) from public.revenue_splits where valid_to is not null) = 1, 'yürürlükteki oran ileri tarihle kapatılabilir');
select t.throws($$insert into public.settings (key, scope, workspace_id, value) values ('reminders.x', 'track', '00000000-0000-4000-d000-00000000000a', '1')$$, 'track kapsamlı ayar kapsam kimliği ister');
rollback;

begin;
select t.throws($$update public.audit_log set action = 'x'$$, 'denetim kaydı değiştirilemez (tablo sahibi için bile)');
rollback;
begin;
select t.throws($$delete from public.journey_events$$, 'yolculuk günlüğü silinemez');
rollback;

-- ===================== Yapay zekâ ile içe aktarma: kota =====================
begin; select t.as_user(:P);
insert into public.settings (key, scope, value, valid_from) values ('ai.import_monthly_limit', 'global', '2', now() - interval '1 minute');
select t.as_user(:OA);
select t.throws($$insert into public.settings (key, scope, workspace_id, value) values ('ai.import_monthly_limit', 'workspace', '00000000-0000-4000-d000-00000000000a', '999')$$, 'klinik kendi yapay zekâ kotasını yükseltemez');
select public.begin_ai_import(:WA, 1200) as imp1 \gset
select t.ok((:'imp1'::jsonb->>'model') = 'claude-opus-5-5', 'varsayılan model kullanılır');
select t.ok((:'imp1'::jsonb->>'remaining')::int = 1, 'kalan hak bildirilir');
select public.finish_ai_import((:'imp1'::jsonb->>'id')::uuid, false, 0, 0, 'model hatası');
select t.ok((public.ai_import_quota(:WA)->>'used')::int = 0, 'başarısız deneme kotadan düşmez');
select public.begin_ai_import(:WA, 1200) as imp2 \gset
select public.finish_ai_import((:'imp2'::jsonb->>'id')::uuid, true, 900, 1500);
select t.throws($$select public.finish_ai_import('$$ || (:'imp2'::jsonb->>'id') || $$', true, 1, 1)$$, 'kapanmış kayıt yeniden yazılamaz');
select public.begin_ai_import(:WA, 1200) as imp3 \gset
select t.throws($$select public.begin_ai_import('00000000-0000-4000-d000-00000000000a', 1200)$$, 'aylık hak dolunca yeni içe aktarma açılmaz');
select t.throws($$select public.begin_ai_import('00000000-0000-4000-d000-00000000000a', 999999)$$, 'çok uzun belge reddedilir');
select t.throws($$select public.begin_ai_import('00000000-0000-4000-d000-00000000000b', 10)$$, 'başka kliniğin hakkı kullanılamaz');
select t.throws($$insert into public.ai_imports (workspace_id, model, input_chars) values ('00000000-0000-4000-d000-00000000000a', 'x', 1)$$, 'kayıt doğrudan yazılamaz');
select t.ok((select sum(output_tokens) from public.ai_imports where workspace_id = :WA) = 1500, 'yönetici jeton kullanımını görür');
select t.as_user(:C1);
select t.throws($$select public.begin_ai_import('00000000-0000-4000-d000-00000000000a', 10)$$, 'danışan içe aktarma başlatamaz');
select t.ok((select count(*) from public.ai_imports) = 0, 'danışan kullanım kaydını görmez');
select t.as_user(:OB);
select t.ok((select count(*) from public.ai_imports) = 0, 'başka klinik kullanım kaydını görmez');
select t.as_user(:P);
insert into public.settings (key, scope, value, valid_from) values ('ai.import_monthly_limit', 'global', '0', now());
select t.throws($$select public.begin_ai_import('00000000-0000-4000-d000-00000000000a', 10)$$, 'sınır 0 iken özellik kapalı');
rollback;

-- ===================== Egzersiz formları =====================
begin; select t.as_user(:OA);
insert into public.instruments (id, workspace_id, code, name, purpose, exercise_settings) values
  ('00000000-0000-4000-f000-0000000000e1', :WA, 'dusunce_kaydi', 'Düşünce kaydı', 'exercise',
   '{"reminder":{"mode":"daily","time":"20:00","clientCanChange":true},"shareWithExpert":false}');
select t.throws($$insert into public.instruments (workspace_id, code, name, purpose, exercise_settings) values ('00000000-0000-4000-d000-00000000000a', 'x_bad', 'x', 'exercise', '{"reminder":{"mode":"daily","time":"25:00"}}')$$, 'geçersiz hatırlatma saati reddedilir');
select t.throws($$insert into public.instruments (workspace_id, code, name, purpose, exercise_settings) values ('00000000-0000-4000-d000-00000000000a', 'x_bad2', 'x', 'exercise', '{"reminder":{"mode":"weekdays","time":"09:00","days":[0,8]}}')$$, 'geçersiz gün reddedilir');
insert into public.instrument_versions (id, instrument_id, version, definition) values
  ('00000000-0000-4000-f000-0000000000e2', '00000000-0000-4000-f000-0000000000e1', 1,
   '{"instructions":"Bugünkü düşünceni yaz.","items":[{"id":"durum","type":"text","multiline":true},{"id":"yogunluk","type":"number","min":0,"max":10,"display":"slider"},{"id":"yaptim","type":"single_choice","display":"checkbox","options":[{"value":0,"label":"Hayır"},{"value":1,"label":"Evet"}]}]}');
update public.instrument_versions set status = 'published' where id = '00000000-0000-4000-f000-0000000000e2';
select t.ok((select status from public.instrument_versions where id = '00000000-0000-4000-f000-0000000000e2') = 'published', 'uzun not, 0–10 ve onay kutusu içeren form yayınlanır');
insert into public.assignments (id, workspace_id, client_id, expert_id, instrument_version_id, schedule)
  values ('00000000-0000-4000-c000-0000000000e1', :WA, :C1, :E, '00000000-0000-4000-f000-0000000000e2', '{"type":"recurring","everyDays":1,"times":30}');
select t.ok((select reminder ->> 'time' from public.assignments where id = '00000000-0000-4000-c000-0000000000e1') = '20:00', 'formun hatırlatması atamaya kopyalandı');
select t.ok((select not share_with_expert from public.assignments where id = '00000000-0000-4000-c000-0000000000e1'), 'paylaşmama tercihi atamaya kopyalandı');
insert into public.assignments (id, workspace_id, client_id, expert_id, instrument_version_id, reminder)
  values ('00000000-0000-4000-c000-0000000000e2', :WA, :C1, :E, '00000000-0000-4000-f000-0000000000e2', '{"mode":"after_session","time":"10:00","afterDays":2,"clientCanChange":false}');
select t.ok((select reminder ->> 'mode' from public.assignments where id = '00000000-0000-4000-c000-0000000000e2') = 'after_session', 'uzman atamada farklı hatırlatma seçebilir');
select public.copy_instrument_to_workspace('00000000-0000-4000-f000-0000000000e2', :WA) as cv \gset
select t.ok((select purpose = 'exercise' and exercise_settings ? 'reminder' from public.instruments i join public.instrument_versions v on v.instrument_id = i.id where v.id = :'cv'), 'kopya formun türünü ve ayarlarını taşır');

select t.as_user(:C1);
select public.submit_assessment('00000000-0000-4000-f000-0000000000e2', '{"durum":"Toplantıda gerildim","yogunluk":6,"yaptim":1}', '00000000-0000-4000-c000-0000000000e1');
select t.ok((select count(*) from public.my_exercise_entries()) = 1, 'danışan kendi kaydını görür');
select t.ok((select answers ->> 'durum' from public.my_exercise_entries('00000000-0000-4000-f000-0000000000e1')) = 'Toplantıda gerildim', 'danışan notunu okur');
select t.ok((select count(*) from public.my_exercise_entries()) = 1 and (select count(*) from public.my_exercise_entries() where not shared) = 1, 'kayıt paylaşılmadı olarak işaretlendi');
select public.set_my_reminder('00000000-0000-4000-c000-0000000000e1', '{"mode":"daily","time":"08:30","clientCanChange":false}');
select t.ok((select reminder ->> 'time' from public.assignments where id = '00000000-0000-4000-c000-0000000000e1') = '08:30', 'danışan hatırlatma saatini değiştirir');
select t.ok((select (reminder ->> 'clientCanChange')::boolean from public.assignments where id = '00000000-0000-4000-c000-0000000000e1'), 'danışan değiştirme iznini kendinden alamaz');
select t.throws($$select public.set_my_reminder('00000000-0000-4000-c000-0000000000e1', '{"mode":"daily","time":"99:00"}')$$, 'geçersiz saat reddedilir');
select t.throws($$select public.set_my_reminder('00000000-0000-4000-c000-0000000000e2', '{"mode":"none"}')$$, 'uzmanın kilitlediği hatırlatma değiştirilemez');
update public.assignments set share_with_expert = true where id = '00000000-0000-4000-c000-0000000000e1';
select t.ok((select share_with_expert from public.assignments where id = '00000000-0000-4000-c000-0000000000e1') = false, 'paylaşım ayarı danışanca değişmedi');

select t.as_user(:E);
select t.ok((select count(*) from public.assessment_responses where instrument_id = '00000000-0000-4000-f000-0000000000e1') = 0, 'uzman paylaşılmayan notu okuyamaz');
select t.ok((select count(*) from public.response_log(:WA, :C1) where not shared) = 1, 'uzman formun doldurulduğunu görür');
select t.as_user(:OA);
select t.ok((select count(*) from public.assessment_responses where instrument_id = '00000000-0000-4000-f000-0000000000e1') = 0, 'klinik sahibi de paylaşılmayan notu okuyamaz');
update public.assignments set share_with_expert = true where id = '00000000-0000-4000-c000-0000000000e1';
select t.ok((select count(*) from public.assessment_responses where instrument_id = '00000000-0000-4000-f000-0000000000e1') = 0, 'sonradan açılan paylaşım eski notu açmaz');
select t.as_user(:C1);
select public.submit_assessment('00000000-0000-4000-f000-0000000000e2', '{"durum":"Daha iyi","yogunluk":3,"yaptim":1}', '00000000-0000-4000-c000-0000000000e1');
select t.as_user(:E);
select t.ok((select count(*) from public.assessment_responses where instrument_id = '00000000-0000-4000-f000-0000000000e1') = 1, 'paylaşım açıldıktan sonraki not uzmana görünür');
select t.as_user(:OB);
select t.throws(format($$select * from public.response_log(%L, %L)$$, :WA, :C1), 'başka klinik kayıt listesini göremez');
select t.as_user(:C2);
select t.ok((select count(*) from public.my_exercise_entries()) = 0, 'danışan başkasının kaydını görmez');
select t.throws(format($$select * from public.response_log(%L, %L)$$, :WA, :C1), 'danışan kayıt listesini göremez');
rollback;

-- ===================== Kütüphane özeti =====================
begin; select t.as_user(:OA);
select t.ok((select count(*) from public.library_overview(:WA) where item_type = 'program') >= 1, 'klinik kütüphane özetinde programları görür');
select t.ok((select bool_and(workspace_id = :WA::uuid or published_version_id is not null) from public.library_overview(:WA)), 'başkasının yayında olmayan içeriği listelenmez');
select t.ok((select pages from public.library_overview(:WA) where id = (select program_id from public.program_versions where id = :V1)) > 0, 'sayfa sayısı hesaplanır');
select t.as_user(:OB);
select t.ok((select count(*) from public.library_overview(:WB) where workspace_id = :WA) = 0, 'başka kliniğin özel içeriği görünmez');
select t.as_user(:C1);
select t.ok((select coalesce(max(clients), 0) from public.library_overview(:WA)) <= 1, 'danışan yalnız kendini sayabilir, başkalarını görmez');
rollback;

-- ===================== İçe aktarma türü =====================
begin; select t.as_user(:OA);
select public.begin_ai_import(:WA, 500, 'exercise') as ex1 \gset
select t.ok((select kind from public.ai_imports where id = (:'ex1'::jsonb->>'id')::uuid) = 'exercise', 'egzersiz formu içe aktarması kaydedilir');
select t.throws($$select public.begin_ai_import('00000000-0000-4000-d000-00000000000a', 500, 'video')$$, 'bilinmeyen içe aktarma türü reddedilir');
rollback;

-- ===================== Programa kayıt =====================
begin; select t.as_user(:OA);
select public.enroll_in_program(:WA, :C2, :V1, '00000000-0000-4000-e000-000000000020', :E) as en \gset
select t.ok((select status from public.enrollments where id = :'en') = 'active', 'danışan haftalık programa kaydedildi');
select t.ok((select count(*) from public.enrollment_weeks where enrollment_id = :'en' and state = 'open' and seq = 1) = 1, 'ilk hafta açıldı');
select t.throws(format($$select public.enroll_in_program(%L, %L, %L, %L)$$, :WA, :C2, :V1, '00000000-0000-4000-e000-000000000020'), 'aynı anda ikinci program açılmaz');
select t.as_user(:C2);
select t.ok((select count(*) from public.enrollment_weeks where enrollment_id = :'en') = 1, 'danışan açılan haftasını görür');
select t.throws(format($$select public.enroll_in_program(%L, %L, %L, %L)$$, :WA, :C2, :V1, '00000000-0000-4000-e000-000000000020'), 'danışan kendini kaydedemez');
select t.as_user(:E);
select t.throws(format($$select public.enroll_in_program(%L, %L, %L, %L, %L)$$, :WA, :C2, :V1, '00000000-0000-4000-e000-000000000020', :OA), 'uzman başkası adına kayıt açamaz');
select t.as_user(:OB);
select t.throws(format($$select public.enroll_in_program(%L, %L, %L, %L)$$, :WA, :C2, :V1, '00000000-0000-4000-e000-000000000020'), 'başka klinik kayıt açamaz');
rollback;

-- ===================== Terapi yaklaşımları =====================
begin; select t.as_user(:P);
insert into public.therapy_approaches (id, name, position) values ('00000000-0000-4000-e000-0000000000f1', 'Test yaklaşımı', 99);
insert into public.program_approaches (program_id, approach_id) values ((select program_id from public.program_versions where id = :V1), '00000000-0000-4000-e000-0000000000f1');
select t.ok((select count(*) from public.therapy_approaches) >= 8, 'platform yaklaşım ekler (başlangıç listesi + yeni)');
select t.throws($$insert into public.program_approaches values ('00000000-0000-4000-b000-0000000000a1', '00000000-0000-4000-e000-0000000000f1')$$, 'klinik içeriğine yaklaşım etiketi konmaz');
select t.as_user(:OA);
select t.ok((select '00000000-0000-4000-e000-0000000000f1'::uuid = any (approaches) from public.library_overview(:WA) where id = (select program_id from public.program_versions where id = :V1)), 'klinik kütüphane içeriğinin yaklaşımını görür');
select t.throws($$insert into public.therapy_approaches (name) values ('Klinik yaklaşımı')$$, 'klinik yaklaşım listesini değiştiremez');
delete from public.program_approaches;
select t.as_user(:P);
select t.ok((select count(*) from public.program_approaches) = 1, 'klinik etiket silemez');
rollback;

-- ===================== Kütüphanede silme =====================
begin; select t.as_anon(); reset role; -- kurulum (RLS dışı)
-- Hiç kullanılmamış taslak program: tamamen silinir (sürüm, modül ve sayfalarıyla).
insert into public.programs (id, workspace_id, code, name) values ('00000000-0000-4000-b000-0000000000d1', :WA, 'silinecek', 'Silinecek');
insert into public.program_versions (id, program_id, version) values ('00000000-0000-4000-b000-0000000000d2', '00000000-0000-4000-b000-0000000000d1', 1);
insert into public.modules (program_version_id, position, code, title) values ('00000000-0000-4000-b000-0000000000d2', 1, 'mm', 'M');
select t.as_user(:OA);
select t.ok(public.delete_library_item('program', '00000000-0000-4000-b000-0000000000d1') = 'deleted', 'kullanılmamış program tamamen silinir');
select t.ok((select count(*) from public.program_versions where id = '00000000-0000-4000-b000-0000000000d2') = 0, 'sürümleri de silinir');
-- Yayınlanmış ama kullanılmamış form: silinir.
insert into public.instruments (id, workspace_id, code, name, purpose) values ('00000000-0000-4000-f000-0000000000d1', :WA, 'sil_form', 'Silinecek form', 'exercise');
insert into public.instrument_versions (id, instrument_id, version, definition) values ('00000000-0000-4000-f000-0000000000d2', '00000000-0000-4000-f000-0000000000d1', 1, '{"items":[{"id":"n","type":"text"}]}');
update public.instrument_versions set status = 'published' where id = '00000000-0000-4000-f000-0000000000d2';
-- Uzman başkasının içeriğini silemez.
select t.as_user(:E);
select t.throws($$select public.delete_library_item('form', '00000000-0000-4000-f000-0000000000d1')$$, 'uzman başkasının oluşturduğu içeriği silemez');
select t.as_user(:OB);
select t.throws($$select public.delete_library_item('form', '00000000-0000-4000-f000-0000000000d1')$$, 'başka klinik silemez');
select t.as_anon(); reset role;
-- Bir programın sayfasında kullanılan form arşivlenir, silinmez.
insert into public.programs (id, workspace_id, code, name) values ('00000000-0000-4000-b000-0000000000d3', :WA, 'formlu', 'Formlu');
insert into public.program_versions (id, program_id, version) values ('00000000-0000-4000-b000-0000000000d4', '00000000-0000-4000-b000-0000000000d3', 1);
insert into public.modules (id, program_version_id, position, code, title) values ('00000000-0000-4000-b000-0000000000d5', '00000000-0000-4000-b000-0000000000d4', 1, 'mm', 'M');
insert into public.weeks (id, program_version_id, module_id, position, title) values ('00000000-0000-4000-b000-0000000000d6', '00000000-0000-4000-b000-0000000000d4', '00000000-0000-4000-b000-0000000000d5', 1, 'H');
insert into public.pages (id, program_version_id, week_id, position, title) values ('00000000-0000-4000-b000-0000000000d7', '00000000-0000-4000-b000-0000000000d4', '00000000-0000-4000-b000-0000000000d6', 1, 'S');
insert into public.blocks (program_version_id, page_id, position, type, props) values ('00000000-0000-4000-b000-0000000000d4', '00000000-0000-4000-b000-0000000000d7', 1, 'exercise', '{"instrumentVersionId":"00000000-0000-4000-f000-0000000000d2"}');
select t.as_user(:OA);
select t.ok(public.delete_library_item('form', '00000000-0000-4000-f000-0000000000d1') = 'archived', 'program sayfasında kullanılan form arşivlenir');
select t.ok((select count(*) from public.instrument_versions where id = '00000000-0000-4000-f000-0000000000d2') = 1, 'arşivlenen formun sürümü durur');
select t.ok((select count(*) from public.library_overview(:WA) where id = '00000000-0000-4000-f000-0000000000d1') = 0, 'arşivlenen form kütüphanede görünmez');
select t.throws(format($$insert into public.assignments (workspace_id, client_id, instrument_version_id) values (%L, %L, '00000000-0000-4000-f000-0000000000d2')$$, :WA, :C1), 'arşivlenen form yeni atanamaz');
select t.throws($$select public.delete_library_item('form', '00000000-0000-4000-f000-0000000000d1')$$, 'arşivdeki içerik ikinci kez silinmez');
select public.restore_library_item('form', '00000000-0000-4000-f000-0000000000d1');
select t.ok((select count(*) from public.library_overview(:WA) where id = '00000000-0000-4000-f000-0000000000d1') = 1, 'arşivden geri alınan form kütüphaneye döner');
-- Danışanı olan kütüphane programı (platform): arşivlenir, kayıt sürer, yeni kayıt ve kopya olmaz.
select t.as_user(:P);
select t.ok(public.delete_library_item('program', (select program_id from public.program_versions where id = :V1)) = 'archived', 'danışanı olan program arşivlenir');
select t.as_user(:OA);
select t.ok((select count(*) from public.enrollments where program_version_id = :V1) >= 1, 'mevcut kayıtlar korunur');
select t.ok((select count(*) from public.library_overview(:WA) where id = (select program_id from public.program_versions where id = :V1)) = 0, 'arşivlenen program klinik kütüphanesinde görünmez');
select t.throws(format($$select public.enroll_in_program(%L, %L, %L, %L)$$, :WA, :C2, :V1, '00000000-0000-4000-e000-000000000020'), 'arşivlenen programa yeni kayıt açılmaz');
select t.throws(format($$select public.copy_program_to_workspace(%L, %L)$$, :V1, :WA), 'arşivlenen program kopyalanamaz');
select t.throws(format($$select public.restore_library_item('program', %L)$$, (select program_id from public.program_versions where id = :V1)), 'klinik platform içeriğini geri alamaz');
rollback;

-- ===================== Program sihirbazı ve hafta araçları =====================
begin; select t.as_anon(); reset role;
insert into public.programs (id, workspace_id, code, name) values ('00000000-0000-4000-b000-0000000000e1', :WA, 'sihirbaz', 'Sihirbaz');
insert into public.program_versions (id, program_id, version) values ('00000000-0000-4000-b000-0000000000e2', '00000000-0000-4000-b000-0000000000e1', 1);
select t.as_user(:OA);
select public.build_program_skeleton('00000000-0000-4000-b000-0000000000e2', '[{"title":"Başlangıç","weeks":2},{"title":"","weeks":1}]', '{0,3,1}');
select t.ok((select count(*) from public.modules where program_version_id = '00000000-0000-4000-b000-0000000000e2') = 2, 'sihirbaz 2 bölüm kurar');
select t.ok((select count(*) from public.weeks where program_version_id = '00000000-0000-4000-b000-0000000000e2') = 3, 'sihirbaz 3 hafta kurar');
select t.ok((select count(*) from public.days where program_version_id = '00000000-0000-4000-b000-0000000000e2') = 9, 'her haftada 3 gün');
select t.ok((select string_agg(d.offset_days::text, ',' order by d.position) from public.days d join public.weeks w on w.id = d.week_id where w.program_version_id = '00000000-0000-4000-b000-0000000000e2' and w.position = 1 and w.module_id = (select id from public.modules where program_version_id = '00000000-0000-4000-b000-0000000000e2' and position = 1)) = '0,1,3', 'günler seans gününe göre sıralı');
select t.ok((select title from public.modules where program_version_id = '00000000-0000-4000-b000-0000000000e2' and position = 2) = 'Bölüm 2', 'adsız bölüme ad verilir');
select t.throws($$select public.build_program_skeleton('00000000-0000-4000-b000-0000000000e2', '[{"weeks":0}]')$$, 'sıfır haftalık bölüm reddedilir');
select t.throws($$select public.build_program_skeleton(:V1, '[{"weeks":1}]')$$, 'yayınlanmış sürüme iskelet eklenmez');
-- Bir haftaya ekran ekle, günleri değiştir.
select id as w1 from public.weeks where program_version_id = '00000000-0000-4000-b000-0000000000e2' order by module_id, position limit 1 \gset
select public.add_content('page', :'w1', 'Ekran A', (select id from public.days where week_id = :'w1' and offset_days = 3)) as pg \gset
select public.set_week_days(:'w1', '{0,1}');
select t.ok((select string_agg(offset_days::text, ',' order by position) from public.days where week_id = :'w1') = '0,1', '3. gün kaldırıldı');
select t.ok((select d.offset_days from public.pages p join public.days d on d.id = p.day_id where p.id = :'pg') = 0, 'kalkan günün ekranı ilk güne taşındı');
select public.set_week_days(:'w1', '{}');
select t.ok((select count(*) from public.days where week_id = :'w1') = 0 and (select day_id is null from public.pages where id = :'pg'), 'tek listeye çevrilince ekran haftada kalır');
select public.set_week_days(:'w1', '{0,2}');
select t.ok((select d.offset_days from public.pages p join public.days d on d.id = p.day_id where p.id = :'pg') = 0, 'yeniden günlere bölünce ekran ilk güne gider');
select public.move_page_to(:'pg', (select id from public.days where week_id = :'w1' and offset_days = 2));
select t.ok((select d.offset_days from public.pages p join public.days d on d.id = p.day_id where p.id = :'pg') = 2, 'ekran başka güne taşınır');
insert into public.blocks (program_version_id, page_id, position, type, props) values ('00000000-0000-4000-b000-0000000000e2', :'pg', 1, 'text', '{"md":"Merhaba"}');
select public.copy_week(:'w1') as w2 \gset
select t.ok((select count(*) from public.days where week_id = :'w2') = 2, 'hafta kopyası günleriyle gelir');
select t.ok((select count(*) from public.blocks b join public.pages p on p.id = b.page_id where p.week_id = :'w2') = 1, 'hafta kopyası blokları da kopyalar');
select t.ok((select d.offset_days from public.pages p join public.days d on d.id = p.day_id where p.week_id = :'w2') = 2, 'kopyada ekran aynı günde');
select t.ok((select position from public.weeks where id = :'w2') = (select position + 1 from public.weeks where id = :'w1'), 'kopya hemen arkaya gelir');
select t.ok((select title from public.weeks where id = :'w2') like '% kopyası', 'kopyanın adı "… kopyası"');
select t.ok((select count(*) = count(distinct position) from public.weeks where module_id = (select module_id from public.weeks where id = :'w1')), 'sıra çakışmaz');
select module_id as wmod from public.weeks where id = :'w1' \gset
insert into public.weeks (program_version_id, module_id, position, title)
  values ('00000000-0000-4000-b000-0000000000e2', :'wmod', 99, 'Boş hafta') returning id as wempty \gset
select public.copy_week(:'w1', :'wempty') as w3 \gset
select t.ok(:'w3' = :'wempty' and (select count(*) from public.blocks b join public.pages p on p.id = b.page_id where p.week_id = :'wempty') = 1, 'boş haftanın içine kopyalanır');
select t.ok((select title from public.weeks where id = :'wempty') = 'Boş hafta', 'boş hedefin kendi adı korunur');
select t.throws(format($$select public.copy_week(%L, %L)$$, :'w1', :'w2'), 'dolu haftanın üstüne kopyalanmaz');
select t.as_user(:OB);
select t.throws(format($$select public.copy_week(%L)$$, :'w1'), 'başka klinik haftayı kopyalayamaz');
rollback;

-- ===================== Medya =====================
begin; select t.as_user(:OA);
select public.begin_media_upload(:WA, 'image', 'image/webp', 200000, 'kapak.webp', 1600, 900) as up \gset
select t.ok((:'up'::jsonb ->> 'key') like 'ws/' || :WA || '/%.webp', 'anahtarı sunucu üretir');
select t.ok((select status from public.media_assets where id = (:'up'::jsonb ->> 'id')::uuid) = 'pending', 'yükleme bekliyor');
select public.finish_media_upload((:'up'::jsonb ->> 'id')::uuid);
select t.ok((select status from public.media_assets where id = (:'up'::jsonb ->> 'id')::uuid) = 'ready', 'yükleme tamamlandı');
select t.throws(format($$select public.begin_media_upload(%L, 'video', 'video/quicktime', 1000)$$, :WA), 'desteklenmeyen tür reddedilir');
select t.throws(format($$select public.begin_media_upload(%L, 'image', 'image/png', 50000000)$$, :WA), 'çok büyük resim reddedilir');
select t.ok(((public.media_usage(:WA)) ->> 'used_bytes')::bigint = 200000, 'kullanım hesaplanır');
update public.media_assets set alt = 'Deniz kenarı' where id = (:'up'::jsonb ->> 'id')::uuid;
select t.ok((select alt from public.media_assets where id = (:'up'::jsonb ->> 'id')::uuid) = 'Deniz kenarı', 'açıklama düzenlenir');
select t.as_user(:C1);
select t.throws(format($$select public.begin_media_upload(%L, 'image', 'image/webp', 1000)$$, :WA), 'danışan dosya yükleyemez');
select t.ok((select count(*) from public.media_assets) = 0, 'danışan medya listesini görmez');
select t.as_user(:OB);
select t.ok((select count(*) from public.media_assets) = 0, 'başka klinik medyayı görmez');
select t.throws(format($$select public.delete_media(%L)$$, :'up'::jsonb ->> 'id'), 'başka klinik silemez');
select t.as_user(:P);
insert into public.settings (key, scope, value, valid_from) values ('media.workspace_quota_mb', 'global', '0', now());
select t.as_user(:OA);
select t.throws(format($$select public.begin_media_upload(%L, 'image', 'image/webp', 1000)$$, :WA), 'kota dolunca yükleme reddedilir');
select t.throws(format($$insert into public.settings (key, scope, workspace_id, value, valid_from) values ('media.workspace_quota_mb', 'workspace', %L, '99999', now())$$, :WA), 'klinik kendi kotasını yükseltemez');
-- Kullanımdaki dosya silinmez; kullanılmayan silinir.
select t.as_anon(); reset role;
insert into public.programs (id, workspace_id, code, name) values ('00000000-0000-4000-b000-0000000000f1', :WA, 'medyali', 'Medyalı');
insert into public.program_versions (id, program_id, version) values ('00000000-0000-4000-b000-0000000000f2', '00000000-0000-4000-b000-0000000000f1', 1);
insert into public.modules (id, program_version_id, position, code, title) values ('00000000-0000-4000-b000-0000000000f3', '00000000-0000-4000-b000-0000000000f2', 1, 'mm', 'M');
insert into public.weeks (id, program_version_id, module_id, position, title) values ('00000000-0000-4000-b000-0000000000f4', '00000000-0000-4000-b000-0000000000f2', '00000000-0000-4000-b000-0000000000f3', 1, 'H');
insert into public.pages (id, program_version_id, week_id, position, title) values ('00000000-0000-4000-b000-0000000000f5', '00000000-0000-4000-b000-0000000000f2', '00000000-0000-4000-b000-0000000000f4', 1, 'S');
insert into public.blocks (program_version_id, page_id, position, type, props) values ('00000000-0000-4000-b000-0000000000f2', '00000000-0000-4000-b000-0000000000f5', 1, 'image', jsonb_build_object('assetKey', :'up'::jsonb ->> 'key', 'alt', 'x'));
select t.as_user(:OA);
select t.throws(format($$select public.delete_media(%L)$$, :'up'::jsonb ->> 'id'), 'ekranda kullanılan dosya silinmez');
delete from public.blocks where page_id = '00000000-0000-4000-b000-0000000000f5';
select t.ok(public.delete_media((:'up'::jsonb ->> 'id')::uuid) = :'up'::jsonb ->> 'key', 'kullanılmayan dosya silinir, anahtarı döner');
rollback;

-- ===================== Açılış şekli ve programa özel hatırlatma =====================
begin; select t.as_anon(); reset role;
insert into public.programs (id, workspace_id, code, name) values ('00000000-0000-4000-b000-000000c0c0a1', :WA, 'acilis_t', 'Açılış');
insert into public.program_versions (id, program_id, version) values ('00000000-0000-4000-b000-000000c0c0a2', '00000000-0000-4000-b000-000000c0c0a1', 1);
insert into public.programs (id, workspace_id, code, name, kind) values ('00000000-0000-4000-b000-000000c0c0a5', :WA, 'nefes_t', 'Nefes', 'exercise');
insert into public.program_versions (id, program_id, version) values ('00000000-0000-4000-b000-000000c0c0a6', '00000000-0000-4000-b000-000000c0c0a5', 1);
insert into public.modules (id, program_version_id, position, code, title) values ('00000000-0000-4000-b000-000000c0c0a3', '00000000-0000-4000-b000-000000c0c0a2', 1, 'mm', 'M');
insert into public.weeks (id, program_version_id, module_id, position, title) values ('00000000-0000-4000-b000-000000c0c0a4', '00000000-0000-4000-b000-000000c0c0a2', '00000000-0000-4000-b000-000000c0c0a3', 1, 'H');
insert into public.pages (id, program_version_id, week_id, position, title) values ('00000000-0000-4000-b000-000000c0c0a7', '00000000-0000-4000-b000-000000c0c0a2', '00000000-0000-4000-b000-000000c0c0a4', 1, 'S');
select t.as_user(:OA);
select t.ok((select unlock ->> 'mode' from public.program_versions where id = '00000000-0000-4000-b000-000000c0c0a2') = 'session', 'varsayılan: seansa bağlı');
select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a2', '{"mode":"calendar","everyDays":7}', '{"newWeek":false,"time":"20:30"}');
select t.ok((select unlock ->> 'everyDays' from public.program_versions where id = '00000000-0000-4000-b000-000000c0c0a2') = '7', 'takvime göre açılış kaydedildi');
select t.throws($$select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a2', '{"mode":"calendar","everyDays":0}')$$, 'geçersiz gün sayısı reddedilir');
select t.throws($$select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a2', null, '{"time":"25:00"}')$$, 'geçersiz saat reddedilir');
select t.throws($$select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a2', null, '{"bilinmeyen":1}')$$, 'bilinmeyen anahtar reddedilir');
select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a6', null, '{"reminder":{"mode":"daily","time":"21:00"}}');
select t.ok((select reminders -> 'reminder' ->> 'time' from public.program_versions where id = '00000000-0000-4000-b000-000000c0c0a6') = '21:00', 'egzersizin kendi hatırlatması');
-- Yeni taslak sürüm ayarları taşır; yayındaki sürüm değişmez.
select t.as_anon(); reset role;
insert into public.blocks (program_version_id, page_id, position, type, props) values ('00000000-0000-4000-b000-000000c0c0a2', '00000000-0000-4000-b000-000000c0c0a7', 1, 'practice', '{"programVersionId":"00000000-0000-4000-b000-000000c0c0a6"}');
update public.program_versions set status = 'published' where id = '00000000-0000-4000-b000-000000c0c0a2';
select t.as_user(:OA);
select public.new_program_draft('00000000-0000-4000-b000-000000c0c0a1') as nd \gset
select t.ok((select unlock ->> 'mode' = 'calendar' and reminders ->> 'time' = '20:30' from public.program_versions where id = :'nd'), 'yeni taslak açılış ve hatırlatmaları taşır');
select t.throws($$select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a2', '{"mode":"session"}')$$, 'yayındaki sürümün ayarı değişmez');
-- Ekranda kullanılan egzersiz silinmez, arşivlenir.
select t.as_user(:OA);
select t.ok(public.delete_library_item('program', '00000000-0000-4000-b000-000000c0c0a5') = 'archived', 'ekranda kullanılan egzersiz arşivlenir');
select t.as_user(:OB);
select t.throws($$select public.set_version_settings('00000000-0000-4000-b000-000000c0c0a6', '{"mode":"session"}')$$, 'başka klinik ayarı değiştiremez');
rollback;

-- Kurum / tek uzman daveti
begin; select t.as_user(:P);
insert into public.org_invites (code, kind, name, expires_at) values
  ('KURUMA2345', 'clinic', 'Yeni Klinik', now() + interval '7 days'),
  ('SOLOAB2345', 'solo', '', now() + interval '7 days'),
  ('ESKIOR2345', 'clinic', '', now() - interval '1 day');
select t.as_user(:C4);
select t.ok((select count(*) from public.org_invites) = 0, 'kurum davetlerini yalnız platform görür');
select t.ok(public.check_invite('kuruma2345') ->> 'type' = 'org', 'kod türü okunur');
select t.ok(public.check_invite('ESKIOR2345') is null, 'süresi dolmuş kurum kodu geçersiz');
select t.ok(public.check_invite('DAVETA2345') ->> 'type' = 'member', 'ekip daveti de okunur');
select t.throws($$select public.redeem_org_invite('SOLOAB2345', 'solo-deneme', 'Solo')$$, 'tek uzman önce profil doldurur');
select public.redeem_org_invite('KURUMA2345', 'yeni-klinik', 'Yeni Klinik') as kw \gset
select t.ok(exists (select 1 from public.workspace_members where workspace_id = :'kw' and user_id = :C4 and role = 'owner'), 'kurum davetini kullanan sahip olur');
select t.throws($$select public.redeem_org_invite('KURUMA2345', 'yeni-klinik-2', 'X')$$, 'kurum kodu tek kullanımlık');
insert into public.experts (user_id, title_code) values (:C4, 'clinical_psychologist');
select public.redeem_org_invite('SOLOAB2345', 'solo-deneme', 'Solo') as sw \gset
select t.ok((select count(*) from public.workspace_members where workspace_id = :'sw' and user_id = :C4) = 2, 'tek uzman sahip ve uzman olur');
select t.as_anon();
select t.ok(public.check_invite('SOLOAB2345') is null, 'kullanılmış kod geçersiz');
rollback;

-- Ekranı tamamlama
begin; select t.as_user(:C1);
select public.complete_page('00000000-0000-4000-b000-000000000051');
select public.complete_page('00000000-0000-4000-b000-000000000051');
select t.ok((select count(*) from public.journey_events where type = 'page.completed') = 1, 'ekran tamamlama bir kez yazılır');
select t.as_user(:C2);
select t.throws($$select public.complete_page('00000000-0000-4000-b000-000000000051')$$, 'başkasının haftasındaki ekran tamamlanamaz');
rollback;

-- Ekrandaki formu açma
begin; select t.as_anon(); reset role;
set local session_replication_role = replica;
insert into public.blocks (program_version_id, page_id, position, type, props) values
  ('00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000051', 9, 'assessment',
   '{"instrumentVersionId":"00000000-0000-4000-f000-000000000011"}');
update public.assignments set status = 'cancelled' where id = '00000000-0000-4000-c000-0000000000a1';
set local session_replication_role = origin;
select t.as_user(:C1);
select public.open_page_form('00000000-0000-4000-b000-000000000051', '00000000-0000-4000-f000-000000000011') as fa \gset
select t.ok(public.open_page_form('00000000-0000-4000-b000-000000000051', '00000000-0000-4000-f000-000000000011') = :'fa', 'ekran formu tekrar açılınca aynı atama döner');
select t.ok((select enrollment_id from public.assignments where id = :'fa') = '00000000-0000-4000-c000-000000000001', 'atama program kaydına bağlı');
select t.as_user(:C2);
select t.throws($$select public.open_page_form('00000000-0000-4000-b000-000000000051', '00000000-0000-4000-f000-000000000011')$$, 'başkası bu formu açamaz');
rollback;

-- Yolculuk: kurallar, hafta ilerletme, takvim, egzersiz içeriği
begin; select t.as_anon(); reset role;
set local session_replication_role = replica;
insert into public.rules (program_version_id, name, trigger_event, condition, actions) values
  ('00000000-0000-4000-b000-000000000011', 'Puan yüksek', 'assessment_completed',
   '{"all":[{"fact":"assessment.ornek_olcek.score","op":"gte","value":15}]}',
   '[{"type":"show_page","pageId":"00000000-0000-4000-b000-000000000052"}]');
insert into public.weeks (id, program_version_id, module_id, position, title) values
  ('00000000-0000-4000-b000-0000000000d2', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000021', 2, 'Hafta 2');
set local session_replication_role = origin;
select t.as_user(:C1);
select public.submit_assessment('00000000-0000-4000-f000-000000000011', '{"q1":3,"q2":0,"q3":[1,2,4],"q4":3}', null, '00000000-0000-4000-c000-000000000001');
select t.ok(exists (select 1 from public.journey_events where type = 'page.shown' and payload ->> 'pageId' = '00000000-0000-4000-b000-000000000052'), 'kural koşulu tutunca gizli ekran açılır');
select t.throws($$select public.advance_week('00000000-0000-4000-c000-000000000001')$$, 'danışan haftayı kendisi ilerletemez');
select t.as_user(:E);
select t.ok(public.advance_week('00000000-0000-4000-c000-000000000001', true) = 'repeated', 'uzman haftayı tekrarlatır');
select t.ok((select repeats_used from public.enrollments where id = '00000000-0000-4000-c000-000000000001') = 1, 'tekrar sayılır');
select t.ok(public.advance_week('00000000-0000-4000-c000-000000000001') = 'opened', 'sonraki hafta açılır');
select t.ok((select week_id from public.enrollment_weeks where enrollment_id = '00000000-0000-4000-c000-000000000001' and state = 'open') = '00000000-0000-4000-b000-0000000000d2', 'açık hafta 2. hafta');
select t.ok(public.advance_week('00000000-0000-4000-c000-000000000001') = 'completed', 'son haftadan sonra program tamamlanır');
rollback;
begin; select t.as_anon(); reset role;
set local session_replication_role = replica;
insert into public.weeks (id, program_version_id, module_id, position, title) values
  ('00000000-0000-4000-b000-0000000000d2', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000021', 2, 'Hafta 2');
update public.program_versions set unlock = '{"mode":"calendar","everyDays":7}' where id = '00000000-0000-4000-b000-000000000011';
update public.enrollment_weeks set opened_at = now() - interval '8 days' where enrollment_id = '00000000-0000-4000-c000-000000000001';
set local session_replication_role = origin;
select t.as_user(:C1);
select t.ok(public.sync_weeks() = 1, 'takvimi gelen hafta açılır');
select t.ok(public.sync_weeks() = 0, 'tekrar çağrı yeni hafta açmaz');
select t.as_user(:C2);
select t.throws($$select public.practice_content('00000000-0000-4000-b000-0000000000a2')$$, 'programında olmayan egzersiz okunamaz');
rollback;

-- ===================== Duygu kayıtları (paylaşım gizliliği) =====================
begin; select t.as_user(:C1);
insert into public.mood_entries (mood, note) values ('sad', 'gizli not');
insert into public.mood_entries (mood, note, shared) values ('anxious', 'paylaşılan not', true);
select t.ok((select count(*) from public.mood_entries) = 2, 'danışan kendi duygu kayıtlarını görür');
select t.ok((select workspace_id from public.mood_entries limit 1) = :WA, 'çalışma alanı danışanın kliniğinden gelir');
select t.throws($$update public.mood_entries set mood = 'happy'$$, 'duygu sonradan değiştirilemez');
select t.throws($$insert into public.mood_entries (workspace_id, mood) values ('00000000-0000-4000-d000-00000000000b', 'sad')$$, 'başka kliniğe kayıt yazılamaz');
select t.as_user(:E);
select t.ok((select count(*) from public.mood_entries) = 1, 'uzman yalnız paylaşılan kaydı görür');
select t.ok((select note from public.mood_entries) = 'paylaşılan not', 'paylaşılmayan not uzmana görünmez');
update public.mood_entries set note = 'x';
select t.ok((select note from public.mood_entries) = 'paylaşılan not', 'uzman notu değiştiremez');
select t.as_user(:OA);
select t.ok((select count(*) from public.mood_entries) = 0, 'klinik sahibi paylaşılan notu da göremez (yalnız uzmanı okur)');
select t.as_user(:AA);
select t.ok((select count(*) from public.mood_entries) = 0, 'klinik yöneticisi paylaşılan notu da göremez');
select t.as_user(:OB);
select t.ok((select count(*) from public.mood_entries) = 0, 'başka klinik hiçbir kaydı görmez');
select t.as_user(:P);
select t.ok((select count(*) from public.mood_entries) = 0, 'platform yöneticisi duygu kayıtlarını görmez');
select t.as_user(:C2);
select t.ok((select count(*) from public.mood_entries) = 0, 'diğer danışan göremez');
select t.as_user(:C1);
update public.mood_entries set shared = false;
select t.as_user(:E);
select t.ok((select count(*) from public.mood_entries) = 0, 'danışan paylaşımı geri alınca uzman göremez');
rollback;

-- ===================== Uzmanın kendi ayarları ve kurum kilidi =====================
begin; select t.as_user(:E);
select public.set_my_setting(:WA, 'sessions.expert_buffer_minutes', '25');
select t.ok(internal.ws_setting(:WA, 'sessions.expert_buffer_minutes', '10', :E) = '25', 'uzmanın değeri geçerli olur');
select t.ok(internal.ws_setting(:WA, 'sessions.expert_buffer_minutes', '10', null) = '10', 'başkası için klinik değeri kalır');
select public.set_my_setting(:WA, 'sessions.expert_buffer_minutes', '30');
select t.ok((select count(*) from public.settings where key = 'sessions.expert_buffer_minutes' and scope = 'expert') = 2, 'eski değer silinmez, kapanır');
select t.ok((select count(*) from public.settings where key = 'sessions.expert_buffer_minutes' and scope = 'expert' and valid_to is null) = 1, 'tek geçerli değer kalır');
select public.set_my_setting(:WA, 'sessions.durations', '[25,45]');
select public.set_my_setting(:WA, 'reminders.form_time', '"19:30"');
select public.set_my_setting(:WA, 'sessions.reminder_offsets_minutes', '[60]');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.client_change_min_hours', '5')$$, 'izinli olmayan anahtar reddedilir');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.video_enabled', 'false')$$, 'görüntülü görüşmeyi uzman kapatamaz');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.expert_buffer_minutes', '99')$$, 'sınır dışı değer reddedilir');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.expert_buffer_minutes', '"10"')$$, 'yanlış türde değer reddedilir');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.durations', '[20,20]')$$, 'aynı süre iki kez girilemez');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.durations', '[]')$$, 'en az bir süre gerekir');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'reminders.form_time', '"25:00"')$$, 'geçersiz saat reddedilir');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'reminders.form_mode', '"weekly"')$$, 'listede olmayan seçenek reddedilir');
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000b', 'sessions.expert_buffer_minutes', '20')$$, 'başka klinikte ayar yazılamaz');
select t.as_user(:C1);
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.expert_buffer_minutes', '20')$$, 'danışan uzman ayarı yazamaz');
select t.as_user(:OA);
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.expert_buffer_minutes', '20')$$, 'uzman olmayan yönetici Ayarlarım kullanamaz');
-- Kurum kilitler: uzmanın değeri silinmez ama yok sayılır
insert into public.settings (key, scope, workspace_id, value) values ('team.expert_locked', 'workspace', :WA, '["sessions.expert_buffer_minutes"]');
select t.ok(internal.ws_setting(:WA, 'sessions.expert_buffer_minutes', '10', :E) = '10', 'kilitliyken kurumun değeri geçerli');
select t.ok(internal.ws_setting(:WA, 'sessions.durations', '[20,30,50]', :E) = '[25,45]', 'kilitsiz ayarda uzman değeri sürer');
select t.ok((select count(*) from public.settings where key = 'sessions.expert_buffer_minutes' and scope = 'expert' and valid_to is null) = 1, 'kilit uzmanın değerini silmez');
select t.as_user(:E);
select t.throws($$select public.set_my_setting('00000000-0000-4000-d000-00000000000a', 'sessions.expert_buffer_minutes', '15')$$, 'kilitli ayar değiştirilemez');
select t.as_user(:OA);
insert into public.settings (key, scope, workspace_id, value, valid_from) values ('team.expert_locked', 'workspace', :WA, '[]', clock_timestamp());
select t.ok(internal.ws_setting(:WA, 'sessions.expert_buffer_minutes', '10', :E) = '30', 'kilit açılınca uzmanın değeri geri gelir');
-- Platform kilidi klinikten bağımsız
reset role;
insert into public.settings (key, scope, value) values ('team.expert_locked', 'global', '["sessions.durations"]');
select t.ok(internal.ws_setting(:WA, 'sessions.durations', '[20,30,50]', :E) = '[20,30,50]', 'platform kilidini klinik açamaz');
-- Kliniğin ayarına dönüş
select t.as_user(:E);
select public.set_my_setting(:WA, 'sessions.expert_buffer_minutes', null);
select t.ok(internal.ws_setting(:WA, 'sessions.expert_buffer_minutes', '10', :E) = '10', 'kliniğin ayarına dönülür');
select t.ok((select count(*) from public.settings where key = 'sessions.expert_buffer_minutes' and scope = 'expert' and valid_to is null) = 0, 'dönünce uzmanın geçerli değeri kalmaz');
-- Uzmanın değeri olmayan ayar kliniğin sonraki değişikliğini izler
select t.as_user(:OA);
insert into public.settings (key, scope, workspace_id, value) values ('sessions.expert_buffer_minutes', 'workspace', :WA, '5');
select t.ok(internal.ws_setting(:WA, 'sessions.expert_buffer_minutes', '10', :E) = '5', 'kendi değeri yoksa kliniğin yeni değeri geçerli');
-- Eski, artık izinsiz bir uzman kaydı çözümlemede sayılmaz
reset role;
insert into public.settings (key, scope, workspace_id, scope_ref, value) values ('sessions.video_enabled', 'expert', :WA, :E, 'false');
select t.ok(internal.ws_setting(:WA, 'sessions.video_enabled', 'true', :E) = 'true', 'izinsiz anahtardaki uzman kaydı yok sayılır');
select t.ok(internal.ws_setting(:WA, 'reminders.form_time', '"18:00"', :E) = '"19:30"', 'hatırlatma saati uzmana özel olabilir');
select t.ok(internal.ws_setting(:WA, 'sessions.reminder_offsets_minutes', '[1440,15]', :E) = '[60]', 'seans hatırlatması uzmana özel olabilir');
rollback;

-- ===================== Uzmanı olmayan danışanlar + randevulu uzmanın duygu notu =====================
begin; select t.as_user(:OA);
select t.ok((select count(*) from public.unassigned_clients(:WA) x where x = :C2) = 1, 'hiçbir uzmana bağlı olmayan danışan sayılır');
select t.ok((select count(*) from public.unassigned_clients(:WA) x where x = :C1) = 0, 'programı olan danışan sayılmaz');
select t.as_user(:E);
select t.ok((select count(*) from public.unassigned_clients(:WA)) = 0, 'uzman bu listeyi göremez');
select t.as_user(:C2);
insert into public.mood_entries (mood, note, shared) values ('sad', 'c2 notu', true);
select t.as_user(:E);
select t.ok((select count(*) from public.mood_entries where client_id = :C2) = 0, 'bağı olmayan uzman notu göremez');
reset role;
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min)
  values (:WA, :E, :C2, now() + interval '4 days', 30) returning id as mapp \gset
select t.as_user(:E);
select t.ok((select count(*) from public.mood_entries where client_id = :C2) = 1, 'yalnız randevusu olan uzman paylaşılan notu görür');
select t.as_user(:OA);
select t.ok((select count(*) from public.unassigned_clients(:WA) x where x = :C2) = 0, 'randevusu olan danışan uzmansız sayılmaz');
select t.ok((select count(*) from public.mood_entries where client_id = :C2) = 0, 'yönetici yine göremez');
reset role;
update public.appointments set status = 'cancelled' where id = :'mapp';
select t.as_user(:E);
select t.ok((select count(*) from public.mood_entries where client_id = :C2) = 0, 'iptal edilen randevu bağ sayılmaz');
rollback;

-- ===================== Randevular =====================
begin; select t.as_user(:E);
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '2 days', 50, 'ilk görüşme') as appt \gset
select t.throws($$select public.book_appointment('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', date_trunc('hour', now()) + interval '5 days', 45)$$, 'ayarda olmayan süre reddedilir');
select t.throws($$select public.book_appointment('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', date_trunc('hour', now()) + interval '2 days 20 minutes', 20)$$, 'çakışan randevu reddedilir');
select t.throws($$select public.book_appointment('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', now() - interval '1 hour', 20)$$, 'geçmişe randevu verilemez');
select t.ok(public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '2 days 2 hours', 20) is not null, 'tampondan sonra ikinci randevu verilir');
select t.as_user(:C1);
select t.ok((select count(*) from public.appointments) = 2, 'danışan kendi randevularını görür');
select t.throws($$select public.book_appointment('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', now() + interval '9 days', 20)$$, 'danışan kendine randevu açamaz');
select t.as_user(:C2);
select t.ok((select count(*) from public.appointments) = 0, 'diğer danışan randevuları görmez');
select t.as_user(:OB);
select t.ok((select count(*) from public.appointments) = 0, 'başka klinik randevuları görmez');
select t.as_user(:P);
select t.ok((select count(*) from public.appointments) = 0, 'platform yöneticisi randevuları görmez');
select t.as_user(:E);
select public.set_availability(:WA, '[{"weekday":1,"start":"00:00","end":"23:45"},{"weekday":2,"start":"00:00","end":"23:45"},{"weekday":3,"start":"00:00","end":"23:45"},{"weekday":4,"start":"00:00","end":"23:45"},{"weekday":5,"start":"00:00","end":"23:45"},{"weekday":6,"start":"00:00","end":"23:45"},{"weekday":7,"start":"00:00","end":"23:45"}]');
select t.as_user(:C1);
select s as slot from public.available_slots(:E, :WA, 50, current_date + 4, 1) s limit 1 \gset
select t.ok(:'slot' is not null, 'danışan uzmanın boş saatlerini görür');
select t.throws($$select public.reschedule_appointment('$$ || :'appt' || $$', date_trunc('hour', now()) + interval '2 days 2 hours')$$, 'danışan dolu saate erteleyemez');
select public.reschedule_appointment(:'appt', :'slot', 'işim çıktı');
select t.ok((select starts_at from public.appointments where id = :'appt') = :'slot'::timestamptz, 'danışan onaysız erteler');
select t.as_user(:E);
select t.ok((select note from public.appointment_events where appointment_id = :'appt' and kind = 'rescheduled') = 'işim çıktı', 'uzman erteleme notunu görür');
select public.cancel_appointment(:'appt', 'hasta oldum');
select t.ok((select status from public.appointments where id = :'appt') = 'cancelled', 'uzman iptal eder');
select t.throws($$select public.reschedule_appointment('$$ || :'appt' || $$', now() + interval '6 days')$$, 'iptal edilen randevu ertelenemez');
select t.as_user(:C2);
select t.throws($$select public.cancel_appointment('$$ || :'appt' || $$')$$, 'başkası randevuyu iptal edemez');
rollback;

-- ===================== Mesajlar =====================
begin; select t.as_user(:E);
select t.throws($$select public.send_message($$ || quote_literal(:WA) || $$, $$ || quote_literal(:C1) || $$, 'selam')$$, 'mesajlaşma varsayılan kapalı');
select t.as_user(:C1);
select t.ok(not (select bool_or(messaging) from public.my_experts()), 'danışan uzmanın mesajlaşmasını kapalı görür');
select t.throws($$select public.send_message($$ || quote_literal(:WA) || $$, $$ || quote_literal(:E) || $$, 'selam')$$, 'kapalıyken danışan yazamaz');
select t.throws($$select public.set_my_messaging($$ || quote_literal(:WA) || $$, true)$$, 'danışan uzman ayarını açamaz');
select t.as_user(:E);
select public.set_my_messaging(:WA, true);
select t.ok((select count(*) from public.settings where key = 'messages.expert_open' and scope_ref = :E and valid_to is null) = 1, 'uzman yalnız kendi ayarını yazar');
select t.as_user(:C1);
select t.ok((select bool_or(messaging) from public.my_experts()), 'uzman açınca danışan görür');
select t.as_user(:E);
select public.send_message(:WA, :C1, 'Merhaba, nasılsın?');
select t.as_user(:C1);
select t.ok((select count(*) from public.messages) = 1, 'danışan uzmanın mesajını görür');
select t.ok(public.mark_messages_read(:E) = 1, 'danışan mesajı okundu yapar');
select public.send_message(:WA, :E, 'İyiyim, teşekkürler');
select t.throws($$select public.send_message('00000000-0000-4000-d000-00000000000b', '00000000-0000-4000-a000-0000000000b1', 'selam')$$, 'danışan uzmanı olmayan kişiye yazamaz');
select t.as_user(:OA);
select t.ok((select count(*) from public.messages) = 0, 'klinik yöneticisi mesaj içeriğini göremez');
select t.as_user(:C2);
select t.ok((select count(*) from public.messages) = 0, 'diğer danışan mesajları göremez');
select t.as_user(:P);
select t.ok((select count(*) from public.messages) = 0, 'platform yöneticisi mesajları göremez');
select t.as_user(:E);
select t.ok((select count(*) from public.messages) = 2, 'uzman yazışmayı görür');
select public.set_my_messaging(:WA, false);
select t.as_user(:C1);
select t.throws($$select public.send_message($$ || quote_literal(:WA) || $$, $$ || quote_literal(:E) || $$, 'bir şey daha')$$, 'uzman kapatınca danışan yazamaz');
select t.ok((select count(*) from public.messages) = 2, 'kapatınca eski mesajlar silinmez');
select t.throws($$insert into public.settings (key, scope, workspace_id, scope_ref, value) values ('messages.expert_open', 'expert', $$ || quote_literal(:WA) || $$, $$ || quote_literal(:E) || $$, 'true')$$, 'danışan uzmanın ayarını doğrudan yazamaz');
rollback;

-- ===================== Danışanın ölçek geçmişi =====================
begin; select t.as_user(:E);
update public.assignments set show_scores = false where client_id = :C1;
select t.as_user(:C1);
select public.submit_assessment(:IV, :ANS::jsonb, :ASG);
select t.ok((select count(*) from public.my_assessment_history()) >= 1, 'danışan doldurma tarihlerini görür');
select t.ok((select bool_and(scores is null and answers is null) from public.my_assessment_history()), 'izin yokken puan ve yanıt dönmez');
select t.as_user(:E);
update public.assignments set show_scores = true where id = :ASG;
select t.as_user(:C1);
select t.ok((select answers is not null and scores is not null from public.my_assessment_history() limit 1), 'izin verilince puan ve yanıt görünür');
rollback;

-- ===================== Ölçeğe özel uyarı puanı =====================
\set INS '''00000000-0000-4000-f000-000000000001'''
begin; select t.as_user(:C1);
select t.throws($$select public.set_instrument_alerts($$ || quote_literal(:WA) || $$, $$ || quote_literal(:INS) || $$, '{"total":{"op":"gte","value":10}}')$$, 'danışan uyarı puanı giremez');
select t.as_user(:OB);
select t.throws($$select public.set_instrument_alerts($$ || quote_literal(:WA) || $$, $$ || quote_literal(:INS) || $$, '{"total":{"op":"gte","value":10}}')$$, 'başka klinik uyarı puanı giremez');
select t.as_user(:E);
select t.throws($$select public.set_instrument_alerts($$ || quote_literal(:WA) || $$, $$ || quote_literal(:INS) || $$, '{"total":{"op":"ge","value":10}}')$$, 'geçersiz yön reddedilir');
select t.throws($$select public.set_instrument_alerts($$ || quote_literal(:WA) || $$, $$ || quote_literal(:INS) || $$, '{"total":{"op":"gte","value":"10"}}')$$, 'sayı olmayan değer reddedilir');
-- Sınırda (16 ve üstü) ve alt ölçek "ve altı"
select public.set_instrument_alerts(:WA, :INS, '{"total":{"op":"gte","value":16},"kaygi":{"op":"lte","value":1}}');
select t.as_user(:C1);
select t.ok((select count(*) from public.instrument_alerts) = 0, 'danışan uyarı puanını göremez');
select public.submit_assessment(:IV, :ANS::jsonb, :ASG) as ra \gset
select t.ok(:'ra' not like '%alert%', 'danışana dönen yanıtta uyarı bilgisi yok');
select t.ok((select count(*) from public.assessment_alerts) = 0, 'danışan uyarıyı göremez');
select t.as_user(:E);
select t.ok((select jsonb_array_length(hits) from public.assessment_alerts where response_id = (:'ra'::jsonb ->> 'responseId')::uuid) = 1, 'sınırda (16 = 16) uyarı doğar, alt ölçek 2 > 1 uyarmaz');
-- Programsız atamasız doldurma: toplam 2, sınırın (16) altında
select t.as_user(:C1);
select public.submit_assessment(:IV, '{"q1":0,"q2":3,"q4":2}'::jsonb, null, null, :WA) as rb \gset
select t.as_user(:E);
select t.ok(not exists (select 1 from public.assessment_alerts a, jsonb_array_elements(a.hits) h where a.response_id = (:'rb'::jsonb ->> 'responseId')::uuid and h ->> 'scale' = 'total'), 'sınırın altında toplam puan uyarmaz');
-- Yayındaki ölçekte yeni sürüm açmadan "ve altı" sınırı
select public.set_instrument_alerts(:WA, :INS, '{"total":{"op":"lte","value":2}}');
select t.as_user(:C1);
select public.submit_assessment(:IV, '{"q1":0,"q2":3,"q4":2}'::jsonb, null, null, :WA) as rc \gset
select t.as_user(:E);
select t.ok((select hits -> 0 ->> 'op' from public.assessment_alerts where response_id = (:'rc'::jsonb ->> 'responseId')::uuid) = 'lte', 've altı yönü: düşük puan uyarır (programsız doldurma)');
select t.ok((select hits -> 0 ->> 'op' from public.assessment_alerts where response_id = (:'ra'::jsonb ->> 'responseId')::uuid) = 'gte', 'değişiklik eski doldurmaların uyarısını etkilemez');
select t.as_user(:OA);
select t.ok((select count(*) from public.assessment_alerts) >= 2, 'klinik yöneticisi uyarıları görür');
select t.as_user(:OB);
select t.ok((select count(*) from public.assessment_alerts) = 0, 'başka klinik uyarıları göremez');
select t.as_user(:P);
select t.ok((select count(*) from public.assessment_alerts) = 0, 'KVKK: platform yöneticisi uyarıları göremez');
select t.as_user(:E);
select public.set_instrument_alerts(:WA, :INS, '{}');
select t.ok((select count(*) from public.instrument_alerts) = 0, 'boş bırakınca uyarı puanı kalkar');
reset role;
select t.throws($$update public.assessment_alerts set hits = '[]'$$, 'uyarı kaydı sonradan değiştirilemez');
rollback;

-- ===================== Tekrarlı ölçek takvimi =====================
-- Aynı örnekler packages/shared/test/schedule.test.ts içinde.
select t.ok(internal.next_due_day('{"type":"recurring","everyDays":14,"times":3}', '2026-12-01', null, 0) = '2026-12-01', 'takvim: ilk ölçüm atandığı gün açık');
select t.ok(internal.next_due_day('{"type":"recurring","everyDays":14,"times":3}', '2026-12-01', '2026-12-20', 1) = '2027-01-03', 'takvim: sonraki tarih son doldurmadan sayılır');
select t.ok(internal.next_due_day('{"type":"recurring","everyDays":14,"times":3}', '2026-12-01', '2027-01-03', 3) is null, 'takvim: seri bitince tarih yok');
select t.ok(internal.next_due_day('{"type":"once"}', '2026-12-01', null, 0) = '2026-12-01', 'takvim: tek seferlik');

begin; select t.as_user(:E);
insert into public.assignments (id, workspace_id, client_id, expert_id, instrument_version_id, schedule)
values ('00000000-0000-4000-c000-0000000000f1', :WA, :C1, :E, :IV, '{"type":"recurring","everyDays":14,"times":3}');
\set RA '''00000000-0000-4000-c000-0000000000f1'''
select t.as_user(:C1);
select t.ok((select a.next_due = internal.user_today(:C1) and a.done_count = 0 from public.assignments a where a.id = :RA), 'ilk ölçüm hemen açık, danışan tarihi okur');
select public.submit_assessment(:IV, :ANS::jsonb, :RA);
select t.ok((select a.next_due = internal.user_today(:C1) + 14 and a.done_count = 1 from public.assignments a where a.id = :RA), 'doldurunca sonraki tarih 14 gün sonra');
select t.throws($$select public.submit_assessment('00000000-0000-4000-f000-000000000011', '{"q1":2,"q2":1,"q3":[1,4],"q4":7,"q5":"iyi"}', '00000000-0000-4000-c000-0000000000f1')$$, 'günü gelmeden ikinci doldurma reddedilir (çift gönderim de)');
select t.ok((select count(*) from public.my_assessment_history()) = 1, 'reddedilen gönderim kayıt oluşturmaz');
-- Geç doldurma: ilk ölçüm 20 gün önceymiş gibi
reset role;
set session_replication_role = replica;
update public.assessment_responses set submitted_at = now() - interval '20 days' where assignment_id = :RA;
set session_replication_role = origin;
select t.as_user(:E);
select t.ok((select days_late from public.overdue_assessments(:WA) where assignment_id = :RA) = 6, 'uzman: 6 gün geciken ölçek listede');
select t.as_user(:C1);
select t.ok((select count(*) from public.overdue_assessments(:WA)) = 0, 'danışan gecikme listesini göremez');
select public.submit_assessment(:IV, :ANS::jsonb, :RA);
select t.ok((select a.next_due = internal.user_today(:C1) + 14 from public.assignments a where a.id = :RA), 'geç doldurmadan sonra tarih bugünden sayılır');
select t.as_user(:E);
select t.ok((select count(*) from public.overdue_assessments(:WA) where assignment_id = :RA) = 0, 'doldurulunca gecikme listesinden kalkar');
-- Gecikme sınırı: 2 gün gecikme (varsayılan sınır 3) listede yok
reset role;
set session_replication_role = replica;
update public.assessment_responses set submitted_at = now() - interval '16 days' where assignment_id = :RA;
set session_replication_role = origin;
select t.as_user(:E);
select t.ok((select count(*) from public.overdue_assessments(:WA) where assignment_id = :RA) = 0, '2 gün gecikme sınırın (3) altında: listede yok');
select t.as_user(:C1);
select public.submit_assessment(:IV, :ANS::jsonb, :RA);
select t.ok((select a.status = 'completed' and a.next_due is null and a.done_count = 3 from public.assignments a where a.id = :RA), 'son ölçümde seri tamamlanır');
select t.as_user(:C2);
select t.ok((select count(*) from public.assignments a where a.id = :RA) = 0, 'başka danışan atamayı görmez');
rollback;

-- ===================== Görüntülü görüşme =====================
-- Görüşme testleri için danışanlar uzaktan görüşme onayını vermiş olsun (gizlilik testleri bunu siler).
insert into public.consents (user_id, workspace_id, document_id, kind)
select u, :WA, internal.current_consent_doc(:WA, 'telehealth'), 'telehealth' from unnest(array[:C1, :C2]::uuid[]) u;
begin; select t.as_user(:E);
select public.book_appointment(:WA, :C1, now() + interval '5 minutes', 20) as vap \gset
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '3 days', 20) as vfar \gset
select t.as_user(:C1);
select t.ok((select can_join from public.call_state(:'vap')), 'danışan: 10 dk önce katılabilir');
select t.ok(not (select can_join from public.call_state(:'vfar')), 'uzak randevuya henüz girilemez');
select t.throws($$select public.create_call_code((select id from public.appointments where starts_at > now() + interval '2 days' order by starts_at limit 1))$$, 'erken giriş kodu verilmez');
select public.create_call_code(:'vap') as ccode \gset
select t.as_user(:OA);
select t.throws(format('select public.create_call_code(%L)', :'vap'), 'kurum yöneticisi görüşmeye giremez');
select t.as_user(:C2);
select t.throws(format('select public.create_call_code(%L)', :'vap'), 'başka danışan giremez');
select t.as_anon();
select public.redeem_call_code(:'ccode') as cj \gset
select t.ok((:'cj'::jsonb ->> 'role') = 'client' and (:'cj'::jsonb ->> 'identity') = :C1, 'kod görüşme sırrına çevrilir (danışan)');
select t.throws(format('select public.redeem_call_code(%L)', :'ccode'), 'kod ikinci kez kullanılamaz');
select t.throws($$select public.redeem_call_code('yanlis-kod')$$, 'yanlış kod reddedilir');
select t.ok((public.call_event(:'cj'::jsonb ->> 'secret', 'refresh') ->> 'role') = 'client', 'sırla yeniden jeton alınır');
select t.throws(format('select public.call_event(%L, %L)', :'cj'::jsonb ->> 'secret', 'start'), 'danışan görüşmeyi başlatamaz');
-- Uzman
select t.as_user(:E);
select public.create_call_code(:'vap') as ecode \gset
select t.as_anon();
select public.redeem_call_code(:'ecode') as ej \gset
select public.call_event(:'ej'::jsonb ->> 'secret', 'start');
select t.as_user(:C1);
select t.ok((select started_at is not null and client_joined_at is not null from public.call_sessions where appointment_id = :'vap'), 'başlama ve giriş zamanı kaydedilir');
select t.as_user(:C2);
select t.ok((select count(*) from public.call_sessions) = 0, 'başka danışan görüşme kaydını görmez');
-- Süresi dolmuş kod
select t.as_user(:C1);
select public.create_call_code(:'vap') as oldcode \gset
reset role;
update internal.call_codes set expires_at = now() - interval '1 second' where code_hash = internal.hash_secret(:'oldcode');
select t.as_anon();
select t.throws(format('select public.redeem_call_code(%L)', :'oldcode'), 'süresi dolmuş kod reddedilir');
-- Erteleme sırları geçersiz kılar; yüz yüze randevuya görüşme yok
select t.as_user(:E);
select public.reschedule_appointment(:'vap', now() + interval '8 minutes');
select t.as_anon();
select t.throws(format('select public.call_event(%L, %L)', :'cj'::jsonb ->> 'secret', 'refresh'), 'ertelenince eski görüşme sırrı geçersiz');
select t.as_user(:E);
select public.set_appointment_mode(:'vap', 'in_person');
select t.throws(format('select public.create_call_code(%L)', :'vap'), 'yüz yüze randevuda görüşme kodu yok');
select t.as_user(:C1);
select t.throws(format('select public.set_appointment_mode(%L, %L)', :'vap', 'online'), 'danışan randevu türünü değiştiremez');
rollback;

-- ===================== Bilgisayar kodu ve dış bağlantı =====================
begin; select t.as_user(:E);
select public.book_appointment(:WA, :C1, now() + interval '5 minutes', 20) as dap \gset
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '4 days', 20) as dfar \gset
select t.as_user(:C1);
select public.create_call_code(:'dap', true) as dc1 \gset
select t.ok(char_length(:'dc1') = 8, 'bilgisayar kodu kısa (8 karakter)');
select public.create_call_code(:'dap', true) as dc2 \gset
select t.as_anon();
select t.throws(format('select public.redeem_call_code(%L)', :'dc1'), 'yeni kod eskisini geçersiz kılar');
select t.ok((public.redeem_call_code(lower(substr(:'dc2', 1, 4)) || '-' || lower(substr(:'dc2', 5))) ->> 'desktop')::boolean, 'kısa kod tire ve küçük harfle de kabul edilir');
select t.throws(format('select public.redeem_call_code(%L)', :'dc2'), 'kısa kod ikinci kez kullanılamaz');
-- Deneme sınırı
reset role;
insert into internal.call_code_failures select now() from generate_series(1, 61);
select t.as_user(:C1);
select public.create_call_code(:'dap', true) as dc3 \gset
select t.as_anon();
select t.throws(format('select public.redeem_call_code(%L)', :'dc3'), 'çok hatalı denemeden sonra kod geçici olarak kabul edilmez');
reset role;
delete from internal.call_code_failures;
-- Dış bağlantı: alan adı denetimi
select t.as_user(:E);
select t.throws($$select public.set_my_call_link('00000000-0000-4000-d000-00000000000a', 'external', 'https://zoom.us.kotu.com/j/1')$$, 'sondan benzetme alan adı reddedilir');
select t.throws($$select public.set_my_call_link('00000000-0000-4000-d000-00000000000a', 'external', 'http://zoom.us/j/1')$$, 'https olmayan bağlantı reddedilir');
select t.throws($$select public.set_my_call_link('00000000-0000-4000-d000-00000000000a', 'external', 'https://kotuzoom.us/j/1')$$, 'benzer ama farklı alan adı reddedilir');
select public.set_my_call_link(:WA, 'external', 'https://us02web.zoom.us/j/123?pwd=x');
select t.ok((select provider = 'external' from public.my_call_link(:WA)), 'uzman kendi bağlantısını kaydeder (alt alan kabul)');
select t.throws(format('select public.create_call_code(%L)', :'dap'), 'dış bağlantılı görüşmede Imustro kodu verilmez');
select t.as_user(:C1);
select t.ok((select provider = 'external' and external_url like 'https://us02web.zoom.us/%' from public.call_state(:'dap')), 'danışan pencere içinde bağlantıyı alır');
select t.ok((select external_url is null and provider = 'external' from public.call_state(:'dfar')), 'pencere dışında bağlantı verilmez');
select t.ok((select count(*) from public.my_call_link(:WA)) = 0, 'danışan uzmanın bağlantı ayarını okuyamaz');
select t.as_user(:C2);
select t.ok((select external_url is null from public.call_state(:'dap')), 'başka danışan bağlantıyı göremez');
-- Randevuya özel bağlantı uzman varsayılanından önce gelir
select t.as_user(:E);
select public.set_appointment_link(:'dap', 'https://meet.google.com/abc-defg-hij');
select t.as_user(:C1);
select t.ok((select external_url = 'https://meet.google.com/abc-defg-hij' from public.call_state(:'dap')), 'randevuya özel bağlantı önceliklidir');
select t.throws(format('select public.set_appointment_link(%L, %L)', :'dap', 'https://meet.google.com/x'), 'danışan bağlantı veremez');
-- Kurum dış bağlantıyı kapatırsa Imustro görüşmesine döner
reset role;
insert into public.settings (key, scope, workspace_id, value) values ('sessions.video_external_allowed', 'workspace', :WA, 'false');
select t.as_user(:C1);
select t.ok((select provider = 'imustro' and external_url is null from public.call_state(:'dap')), 'kurum kapatınca dış bağlantı kullanılmaz');
rollback;

-- ===== Görüşme notları (yalnız yazan uzman) =====
begin;
select t.as_user(:E);
reset role;
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min)
values (:WA, :E, :C1, now() - interval '1 hour', 50) returning id as nap \gset
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min)
values (:WA, :OA, :C2, now() - interval '2 hour', 50) returning id as oap \gset
select t.as_user(:E);
select public.save_session_note(:'nap', 'İlk not') as nid \gset
select public.save_session_note(:'nap', 'Düzeltilmiş not');
select t.ok((select count(*) = 1 and max(body) = 'Düzeltilmiş not' from public.session_notes), 'uzman notunu yazar ve günceller (randevu başına tek not)');
select t.throws(format('select public.save_session_note(%L, %L)', :'oap', 'x'), 'başka uzmanın randevusuna not yazılamaz');
select t.throws(format('select public.save_session_note(%L, %L)', :'nap', repeat('a', 20001)), 'not uzunluk sınırı');
select t.throws(format('select public.add_session_note_audio(%L, %L, 60)', :'nid', 'baska/yol/a.webm'), 'ses yolu uzman/not ile başlamalı');
select t.throws(format('select public.add_session_note_audio(%L, %L, 400)', :'nid', :E || '/' || :'nid' || '/a.webm'), 'sesli not süre sınırı (5 dk)');
select public.add_session_note_audio(:'nid', :E || '/' || :'nid' || '/a.webm', 120) as aud1 \gset
select public.add_session_note_audio(:'nid', :E || '/' || :'nid' || '/b.webm', 90);
select t.ok((select count(*) from public.session_note_audio) = 2, 'bir görüşmeye birden çok sesli not eklenir');
reset role;
insert into public.settings (key, scope, workspace_id, value, valid_from) values ('sessions.voice_notes_per_session', 'workspace', :WA, '2', clock_timestamp());
select t.as_user(:E);
select t.throws(format('select public.add_session_note_audio(%L, %L, 30)', :'nid', :E || '/' || :'nid' || '/c.webm'), 'en fazla sesli not sayısı aşılamaz');
select public.delete_session_note_audio(:'aud1');
select t.ok((select count(*) from public.session_note_audio) = 1, 'tek sesli not silinir');
select public.save_session_note(:'nap', '   ');
select t.ok((select public.has_content(n) from public.session_notes n), 'yalnız sesli not: işaret var');
select public.delete_session_note_audio(id) from public.session_note_audio;
select t.ok((select not public.has_content(n) from public.session_notes n), 'yalnız boşluk: not yok sayılır');
select public.save_session_note(:'nap', 'Düzeltilmiş not');
select public.add_session_note_audio(:'nid', :E || '/' || :'nid' || '/b.webm', 90);
insert into storage.objects (bucket_id, name) values ('session-notes', :E || '/' || :'nid' || '/b.webm');
select t.ok((select count(*) from storage.objects) = 1, 'uzman kendi ses dosyasını görür');
select t.throws(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'session-notes', :E || '/' || gen_random_uuid() || '/x.webm'), 'notu olmayan yola dosya yüklenemez');
select t.as_user(:C1);
select t.ok((select count(*) from public.session_notes) = 0, 'danışan notu göremez');
select t.ok((select count(*) from storage.objects) = 0, 'danışan ses dosyasını göremez');
select t.ok((select count(*) from public.session_note_audio) = 0, 'danışan ses kaydını göremez');
select t.throws(format('select public.delete_session_note(%L)', :'nid'), 'danışan notu silemez');
select t.as_user(:OA);
select t.ok((select count(*) from public.session_notes) = 0, 'klinik sahibi uzmanın notunu göremez');
select t.ok((select count(*) from storage.objects) = 0, 'klinik sahibi ses dosyasını göremez');
select t.throws(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'session-notes', :E || '/' || :'nid' || '/y.webm'), 'başkası uzmanın klasörüne dosya koyamaz');
select t.ok((select count(*) from public.session_note_audio) = 0, 'klinik sahibi ses kaydını göremez');
select t.throws(format('select public.add_session_note_audio(%L, %L, 30)', :'nid', :E || '/' || :'nid' || '/z.webm'), 'başkası ses ekleyemez');
select t.as_user(:AA);
select t.ok((select count(*) from public.session_notes) = 0, 'klinik yöneticisi notu göremez');
select t.as_user(:OB);
select t.ok((select count(*) from public.session_notes) = 0, 'başka klinik notu göremez');
reset role;
insert into public.settings (key, scope, workspace_id, value, valid_from) values ('sessions.voice_notes_enabled', 'workspace', :WA, 'false', clock_timestamp());
select t.as_user(:E);
select t.throws(format('select public.add_session_note_audio(%L, %L, 30)', :'nid', :E || '/' || :'nid' || '/d.webm'), 'klinik kapatınca sesli not eklenemez');
select public.delete_session_note(:'nid');
select t.ok((select count(*) from public.session_notes) = 0 and (select count(*) from public.session_note_audio) = 0, 'not silinince sesleri de silinir');
rollback;

-- ===== İlk görüşme formu + danışanın randevu istemesi =====
begin;
select t.as_user(:E);
reset role;
select internal.ensure_intake_form() as ifv \gset
select t.ok(:'ifv' is not null and internal.ensure_intake_form() = :'ifv'::uuid, 'örnek öykü formu bir kez oluşur');
select t.as_user(:E);
select public.set_availability(:WA, '[{"weekday":1,"start":"00:00","end":"23:45"},{"weekday":2,"start":"00:00","end":"23:45"},{"weekday":3,"start":"00:00","end":"23:45"},{"weekday":4,"start":"00:00","end":"23:45"},{"weekday":5,"start":"00:00","end":"23:45"},{"weekday":6,"start":"00:00","end":"23:45"},{"weekday":7,"start":"00:00","end":"23:45"}]');
select t.ok((select count(*) = 1 and bool_and(version_id = :'ifv'::uuid) from public.intake_items(:WA)), 'liste kaydedilmediyse örnek form gelir');
-- Danışan (C1, uzmana programla bağlı) istek açar
select t.as_user(:C1);
select s as rs from public.available_slots(:E, :WA, 50, current_date + 3, 1) s limit 1 \gset
select t.ok((select (rules ->> 'mode') = 'approval' from public.my_booking_options() where expert_id = :E), 'varsayılan: onaylı istek');
select t.throws(format('select public.request_appointment(%L, %L, now() + interval ''2 hours'', 50)', :WA, :E), 'en az 24 saat önceden');
select t.throws(format('select public.request_appointment(%L, %L, now() + interval ''40 days'', 50)', :WA, :E), 'en çok 30 gün sonrası');
select (public.request_appointment(:WA, :E, :'rs', 50, 'İlk görüşmem') ->> 'id') as rq \gset
select t.ok((select status = 'pending' from public.appointment_requests where id = :'rq'), 'istek bekliyor');
select t.ok((select count(*) = 0 from public.appointments where client_id = :C1 and status = 'scheduled'), 'istek randevu sayılmaz');
select t.throws(format('select public.request_appointment(%L, %L, %L::timestamptz + interval ''1 day'', 50)', :WA, :E, :'rs'), 'aynı anda en çok bir bekleyen istek');
select t.ok(not exists (select 1 from public.available_slots(:E, :WA, 50, current_date + 3, 1) s where s = :'rs'::timestamptz), 'bekleyen istek saati tutar');
select t.throws(format('select public.respond_appointment_request(%L, true)', :'rq'), 'danışan kendi isteğini onaylayamaz');
-- Başka danışan uzmanın takvimini göremez, istek açamaz
select t.as_user(:C2);
select t.throws(format('select * from public.available_slots(%L, %L, 50)', :E, :WA), 'bağı olmayan danışan takvimi göremez');
select t.throws(format('select public.request_appointment(%L, %L, %L, 50)', :WA, :E, :'rs'), 'bağı olmayan danışan istek açamaz');
select t.ok((select count(*) from public.appointment_requests) = 0, 'başkasının isteğini görmez');
-- Uzman başka saat önerir, danışan kabul eder
select t.as_user(:E);
select public.propose_other_time(:'rq', :'rs'::timestamptz + interval '2 hours', 'Bu saat olur mu?') as rq2 \gset
select t.ok((select status from public.appointment_requests where id = :'rq') = 'declined'
            and (select requested_by from public.appointment_requests where id = :'rq2') = 'expert', 'uzman başka saat önerir');
select t.throws(format('select public.respond_appointment_request(%L, true)', :'rq2'), 'uzman kendi önerisini onaylayamaz');
select t.as_user(:C1);
select public.respond_appointment_request(:'rq2', true) as ap \gset
select t.ok((select status = 'scheduled' and starts_at = :'rs'::timestamptz + interval '2 hours' from public.appointments where id = :'ap'), 'kabulde randevu oluşur');
-- "Sor" kipinde pencere: ilk randevu
select t.as_user(:E);
select t.ok((public.intake_prompt(:'ap') ->> 'show')::boolean, 'ilk randevuda form penceresi açılır');
select t.ok(public.send_intake(:'ap', array[:'ifv'::uuid]) = 1, 'uzman formu gönderir');
select t.ok(public.send_intake(:'ap', array[:'ifv'::uuid]) = 0, 'bekleyen aynı form ikinci kez gönderilmez');
select t.ok(not (public.intake_prompt(:'ap') ->> 'show')::boolean, 'form gönderildikten sonra pencere açılmaz');
select id as iasg from public.assignments where appointment_id = :'ap' \gset
-- Danışan doldurur; yöneticiler göremez, uzman görür
select t.as_user(:C1);
select public.submit_assessment(:'ifv', '{"reason":"Uykularım bozuk"}', :'iasg') ->> 'responseId' as irs \gset
select public.submit_assessment(:IV, :ANS::jsonb, :ASG) ->> 'responseId' as nrs \gset
select t.as_user(:E);
select t.ok((select count(*) = 1 from public.assessment_responses where id = :'irs'), 'uzman öykü yanıtını okur');
select t.ok((select status = 'completed' from public.assignments where id = :'iasg'), 'doldurulan görüşme öncesi form tamamlanır');
select t.as_user(:OA);
select t.ok((select count(*) = 0 from public.assessment_responses where id = :'irs'), 'klinik sahibi öykü yanıtını okuyamaz');
select t.ok((select count(*) = 1 from public.assessment_responses where id = :'nrs'), 'klinik sahibi diğer ölçek yanıtlarını okumaya devam eder');
select t.as_user(:AA);
select t.ok((select count(*) = 0 from public.assessment_responses where id = :'irs'), 'klinik yöneticisi öykü yanıtını okuyamaz');
select t.as_user(:OB);
select t.ok((select count(*) = 0 from public.assessment_responses where id = :'irs'), 'başka klinik öykü yanıtını okuyamaz');
-- Kopya bayrağı korur
select t.as_user(:OA);
select public.copy_instrument_to_workspace(:'ifv', :WA) as cpv \gset
select t.ok((select i.expert_only from public.instrument_versions v join public.instruments i on i.id = v.instrument_id where v.id = :'cpv'), 'kopyalanan form "yalnız uzman" kalır');
-- İkinci randevu ilk değil; ilk randevu iptal edilirse sonraki ilk sayılır
select t.as_user(:E);
select public.book_appointment(:WA, :C1, now() + interval '9 days', 50) as ap2 \gset
select t.ok(not (public.intake_prompt(:'ap2') ->> 'show')::boolean, 'ikinci randevu ilk sayılmaz');
select public.cancel_appointment(:'ap');
select t.ok((public.intake_prompt(:'ap2') ->> 'show')::boolean, 'ilk randevu iptal edilince sonraki ilk sayılır');
select t.ok((select count(*) from public.assignments where appointment_id = :'ap') = 1, 'randevu iptalinde form silinmez');
-- Kendiliğinden gönder: tek kez
select public.set_my_setting(:WA, 'intake.mode', '"auto"');
select public.set_my_setting(:WA, 'booking.client_mode', '"direct"');
select public.cancel_appointment(:'ap2');
select t.as_user(:C1);
select s as rs3 from public.available_slots(:E, :WA, 50, current_date + 5, 1) s limit 1 \gset
select public.request_appointment(:WA, :E, :'rs3', 50) as r3 \gset
select t.ok((:'r3'::jsonb ->> 'kind') = 'appointment', 'doğrudan kipte randevu hemen oluşur');
select t.ok((select count(*) from public.assignments a where a.appointment_id = (:'r3'::jsonb ->> 'id')::uuid) = 1, 'kendiliğinden gönder: ilk randevuda form atanır');
-- Süresi dolan istek saati tutmaz
reset role;
insert into public.appointment_requests (workspace_id, expert_id, client_id, starts_at, duration_min, requested_by, expires_at)
values (:WA, :E, :C2, :'rs3'::timestamptz + interval '1 day', 50, 'client', now() - interval '1 minute') returning id as old \gset
select t.ok(not internal.appointment_conflict(:E, null, :'rs3'::timestamptz + interval '1 day', 50, 0, null), 'süresi dolan istek saati tutmaz');
select t.as_user(:E);
select t.throws(format('select public.respond_appointment_request(%L, true)', :'old'), 'süresi dolan istek onaylanamaz');
select t.throws($$select public.set_my_setting('$$ || :'WA'::text || $$', 'booking.client_max_open', '9')$$, 'sınır dışı değer reddedilir');
rollback;

-- ===== Sekreter, danışan telefonu, görüşme odaları =====
\set SE '''00000000-0000-4000-a000-0000000000f1'''
\set E2 '''00000000-0000-4000-a000-0000000000e2'''
begin;
select t.as_user(:OA);
reset role;
insert into auth.users (id, email) values (:SE, 'sekreter.a@test.invalid'), (:E2, 'uzman2.a@test.invalid');
insert into public.workspace_members (workspace_id, user_id, role) values (:WA, :SE, 'secretary'), (:WA, :E2, 'expert');
insert into public.experts (user_id, title_code, status) values (:E2, 'clinical_psychologist', 'verified');
select t.ok((select all_experts and perms = '{}' from public.secretary_scopes where secretary_id = :SE), 'sekreter katılınca tüm uzmanlara bakar');
select t.as_user(:SE);
select t.throws(format('select public.book_appointment(%L, %L, now() + interval ''4 days'', 50, '''', %L)', :WA, :C1, :E), 'gizlilik taahhüdü onaylanmadan sekreter işlem yapamaz');
select t.ok(not (public.secretary_home(:WA) ->> 'accepted')::boolean, 'taahhüt bekleniyor');
select public.accept_secretary_terms(:WA);
select t.as_user(:C1);
select t.throws(format('select public.accept_secretary_terms(%L)', :WA), 'sekreter olmayan taahhüt veremez');
-- Odası olmayan alan: eskisi gibi
select t.as_user(:E);
select public.set_availability(:WA, '[{"weekday":1,"start":"00:00","end":"23:45"},{"weekday":2,"start":"00:00","end":"23:45"},{"weekday":3,"start":"00:00","end":"23:45"},{"weekday":4,"start":"00:00","end":"23:45"},{"weekday":5,"start":"00:00","end":"23:45"},{"weekday":6,"start":"00:00","end":"23:45"},{"weekday":7,"start":"00:00","end":"23:45"}]');
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '2 days', 50, 'gizli randevu notu') as sa1 \gset
select t.ok((select room_id is null and onsite is null from public.appointments where id = :'sa1'), 'odası olmayan alanda oda ve yer boş kalır');
select public.save_session_note(:'sa1', 'Gizli seans notu');
select public.set_my_messaging(:WA, true);
select public.send_message(:WA, :C1, 'gizli mesaj');
select t.as_user(:C1);
insert into public.mood_entries (mood, note, shared) values ('sad', 'paylaşılan duygu', true);
select public.submit_assessment(:IV, :ANS::jsonb, :ASG);
-- Sekreter terapi verisini hiçbir yoldan okuyamaz
select t.as_user(:SE);
select t.ok((select count(*) from public.appointments) = 0, 'sekreter randevu tablosunu doğrudan okuyamaz');
select t.ok((select count(*) from public.appointment_events) = 0, 'sekreter randevu notlarını okuyamaz');
select t.ok((select count(*) from public.appointment_requests) = 0, 'sekreter istek notlarını okuyamaz');
select t.ok((select count(*) from public.session_notes) = 0, 'sekreter görüşme notunu okuyamaz');
select t.ok((select count(*) from public.session_note_audio) = 0, 'sekreter sesli notu okuyamaz');
select t.ok((select count(*) from public.assessment_responses) = 0, 'sekreter ölçek yanıtını okuyamaz');
select t.ok((select count(*) from public.assignments) = 0, 'sekreter atamaları okuyamaz');
select t.ok((select count(*) from public.mood_entries) = 0, 'sekreter duygu kartlarını okuyamaz');
select t.ok((select count(*) from public.messages) = 0, 'sekreter mesajları okuyamaz');
select t.ok((select count(*) from public.enrollments) = 0, 'sekreter programı okuyamaz');
select t.ok((select count(*) from public.client_contacts) = 0, 'sekreter telefon tablosunu doğrudan okuyamaz');
select t.throws(format('select public.create_call_code(%L)', :'sa1'), 'sekreter görüşmeye katılamaz');
select t.throws(format('select public.save_session_note(%L, %L)', :'sa1', 'x'), 'sekreter not yazamaz');
select t.ok((select count(*) = 1 from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'sa1'), 'sekreter ajandada randevuyu görür');
select t.ok((select count(*) = 2 from jsonb_array_elements(public.secretary_home(:WA) -> 'experts')), 'sekreter baktığı uzmanları görür');
-- Telefon
select public.set_client_phone(:WA, :C1, '+90 555 000 00 00');
select t.ok((select phone = '+90 555 000 00 00' from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'sa1'), 'yetkili sekreter telefonu görür');
select t.as_user(:C1);
select t.ok((select count(*) = 1 from public.client_contacts), 'danışan kendi telefonunu görür');
select t.ok(public.set_my_phone('+90 555 111 11 11') = 1, 'danışan kendi telefonunu düzeltir');
select t.as_user(:E);
select t.ok((select phone = '+90 555 111 11 11' from public.client_contacts where client_id = :C1), 'uzman danışanının telefonunu görür');
select t.as_user(:C2);
select t.ok((select count(*) from public.client_contacts) = 0, 'başka danışan telefonu göremez');
select t.as_user(:OB);
select t.ok((select count(*) from public.client_contacts) = 0, 'başka klinik telefonu göremez');
select t.throws(format('select * from public.agenda_board(%L, now(), now() + interval ''1 day'')', :WA), 'başka klinik ajandayı göremez');
-- Başka kliniğe erişim yok
select t.as_user(:SE);
select t.throws(format('select * from public.agenda_board(%L, now(), now() + interval ''1 day'')', :WB), 'sekreter başka kliniğin ajandasını göremez');
select t.throws(format('select * from public.secretary_clients(%L)', :WB), 'sekreter başka kliniğin danışanlarını göremez');
select t.ok((select count(*) from public.secretary_clients(:WA)) = 2, 'sekreter klinik danışanlarını görür');
-- Sekreter randevu verir, erteler, geldi/gelmedi işaretler
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '3 days', 50, '', :E) as sa2 \gset
select t.ok((select created_by_name is not distinct from (select display_name from public.profiles where id = :SE)
             from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'sa2'), 'kimin verdiği görünür');
select public.reschedule_appointment(:'sa2', date_trunc('hour', now()) + interval '3 days 2 hours');
select t.ok((select count(*) = 1 from public.agenda_board(:WA, now(), now() + interval '7 days') b
             where b.id = :'sa2' and b.starts_at = date_trunc('hour', now()) + interval '3 days 2 hours'), 'sekreter erteler');
-- Yetki kapatma: sekreter düzeyi ve uzman düzeyi
select t.as_user(:OA);
select public.set_secretary_scope(:WA, :SE, true, '{}', '{"cancel":false,"phone":false}');
select t.as_user(:SE);
select t.throws(format('select public.cancel_appointment(%L)', :'sa2'), 'iptal yetkisi kapalıysa sunucu reddeder');
select t.ok((select phone is null from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'sa1'), 'telefon yetkisi kapalıysa numara gelmez');
select t.as_user(:OA);
select public.set_secretary_scope(:WA, :SE, true, '{}', '{}');
select t.as_user(:E);
select public.set_my_secretary_limits(:WA, '{"cancel":false}');
select t.as_user(:SE);
select t.throws(format('select public.cancel_appointment(%L)', :'sa2'), 'uzman kapatınca sekreter iptal edemez');
select t.as_user(:E);
select public.set_my_secretary_limits(:WA, '{}');
select t.throws($$select public.set_my_secretary_limits('00000000-0000-4000-d000-00000000000a', '{"x":true}')$$, 'bilinmeyen yetki reddedilir');
select t.as_user(:SE);
select public.cancel_appointment(:'sa2');
-- Kapsam dışı uzman
select t.as_user(:OA);
select public.set_secretary_scope(:WA, :SE, false, array[:E2]::uuid[], '{}');
select t.as_user(:SE);
select t.ok((select count(*) from public.agenda_board(:WA, now(), now() + interval '7 days')) = 0, 'kapsam dışı uzmanın randevuları görünmez');
select t.throws(format('select public.book_appointment(%L, %L, now() + interval ''4 days'', 50, '''', %L)', :WA, :C1, :E), 'kapsam dışı uzmana randevu verilemez');
select t.throws(format('select * from public.available_slots(%L, %L, 50)', :E, :WA), 'kapsam dışı uzmanın takvimi görünmez');
select t.throws(format('select public.set_client_phone(%L, %L, %L)', :WA, :C1, '+90 555 222 22 22'), 'kapsam dışı danışanın telefonu değiştirilemez');
select t.ok((select count(*) from public.secretary_clients(:WA)) = 1, 'kapsam dışı danışan listede görünmez');
select t.throws(format('select public.set_secretary_scope(%L, %L, true, ''{}'', ''{}'')', :WA, :SE), 'sekreter kendi kapsamını değiştiremez');
select t.as_user(:OA);
select public.set_secretary_scope(:WA, :SE, true, '{}', '{}');
-- Odalar: dört durum
select (public.save_room(:WA, null, 'Oda 1') ->> 'id') as r1 \gset
select t.as_user(:SE);
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '5 days', 50, '', :E, 'in_person') as ra1 \gset
select t.ok((select room_id = :'r1'::uuid and onsite from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'ra1'), 'yüz yüze: oda verilir');
select t.throws(format('select public.book_appointment(%L, %L, %L::timestamptz, 50, '''', %L, ''in_person'')', :WA, :C2, date_trunc('hour', now()) + interval '5 days 30 minutes', :E2), 'aynı oda iki kez verilmez');
select public.book_appointment(:WA, :C2, date_trunc('hour', now()) + interval '5 days 30 minutes', 50, '', :E2, 'online', null, false) as ra2 \gset
select t.ok((select room_id is null and not onsite from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'ra2'), 'çevrim içi + uzman dışarıda: oda gerekmez');
select t.throws(format('select public.set_appointment_place(%L, ''online'', true)', :'ra2'), 'uzman klinikteyse ve oda yoksa reddedilir');
select t.as_user(:OA);
select (public.save_room(:WA, null, 'Oda 2', '', '[]', true, 1) ->> 'id') as r2 \gset
select t.as_user(:SE);
select public.set_appointment_place(:'ra2', 'online', true);
select t.ok((select room_id = :'r2'::uuid and onsite from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'ra2'), 'çevrim içi + uzman klinikte: oda verilir');
select t.throws(format('select public.set_appointment_place(%L, ''online'', true, %L)', :'ra2', :'r1'), 'seçilen dolu oda reddedilir');
select public.book_appointment(:WA, :C2, date_trunc('hour', now()) + interval '6 days', 50, '', :E2) as ra3 \gset
select t.ok((select room_id is not null and onsite from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'ra3'), 'uzman alışkanlığı varsayılan: klinikte');
select t.as_user(:E2);
select public.set_expert_room_prefs(:WA, :E2, :'r2', false);
select t.throws(format('select public.set_expert_room_prefs(%L, %L, null, true)', :WA, :E), 'uzman başkasının tercihini değiştiremez');
select t.as_user(:SE);
select public.book_appointment(:WA, :C2, date_trunc('hour', now()) + interval '6 days 3 hours', 50, '', :E2) as ra4 \gset
select t.ok((select room_id is null and not onsite from public.agenda_board(:WA, now(), now() + interval '7 days') b where b.id = :'ra4'), 'uzman "dışarıdan bağlanırım" derse oda verilmez');
-- Bekleyen istek odayı tutar
select t.as_user(:OA);
select public.save_room(:WA, :'r2', 'Oda 2', '', '[]', false, 1);
select public.cancel_appointment(:'sa1');
select public.cancel_appointment(:'ra1');
select t.as_user(:C1);
select s as rslot from public.available_slots(:E, :WA, 50, current_date + 8, 1, null, false, 'in_person') s limit 1 \gset
select (public.request_appointment(:WA, :E, :'rslot', 50, '', 'in_person') ->> 'id') as rq \gset
select t.as_user(:SE);
select t.ok((select count(*) = 1 from public.board_requests(:WA) where id = :'rq' and room_id = :'r1'::uuid), 'istek odayı ayırır, sekreter isteği görür');
select t.throws(format('select public.book_appointment(%L, %L, %L, 50, '''', %L, ''in_person'')', :WA, :C2, :'rslot', :E2), 'bekleyen istek odayı tutar');
select public.respond_appointment_request(:'rq', true) as rqa \gset
select t.ok((select room_id = :'r1'::uuid from public.agenda_board(:WA, now(), now() + interval '15 days') b where b.id = :'rqa'), 'sekreter isteği onaylar, oda korunur');
select t.as_user(:C1);
select t.ok((select r.name = 'Oda 1' from public.appointments a join public.rooms r on r.id = a.room_id where a.id = :'rqa'), 'danışan yüz yüze randevunun odasını görür');
select t.as_user(:OA);
select t.ok(public.delete_room(:'r1') = 'deactivated', 'geçmişi olan oda silinmez, pasif olur');
select t.as_user(:SE);
select t.throws(format('select public.save_room(%L, null, %L)', :WA, 'Oda 3'), 'sekreter oda ekleyemez');
select t.ok(public.create_client_invite(:WA) is not null, 'sekreter yeni danışan davet kodu üretir');
select t.as_user(:OA);
select public.set_secretary_scope(:WA, :SE, true, '{}', '{"clients":false}');
select t.as_user(:SE);
select t.throws(format('select public.create_client_invite(%L)', :WA), 'klinik kapatınca sekreter danışan ekleyemez');
rollback;

-- ===================== Gizlilik ve güvenlik (KVKK) =====================
begin;
delete from public.consents where user_id = :C1;
select t.as_user(:C1);
select id as oldkv from public.consent_documents where workspace_id is null and kind = 'kvkk' \gset
select t.ok((select count(*) = 3 from public.my_pending_consents(:WA)), 'danışandan üç ayrı onay istenir');
select t.ok((select bool_and(is_sample) from public.my_pending_consents(:WA)), 'klinik metin yazmadıysa platformun örnek metni geçerli');
select t.ok(public.accept_consents(:WA, array(select document_id from public.my_pending_consents(:WA))) = 3, 'danışan üç metni onaylar');
select t.ok((select count(*) = 0 from public.my_pending_consents(:WA)), 'onaydan sonra bekleyen metin kalmaz');
select t.ok((select count(*) = 3 from public.consents where accepted_at is not null), 'kim, hangi sürüm, ne zaman kaydedilir');
select t.throws(format('insert into public.consents (user_id, workspace_id, document_id, kind) values (%L, %L, %L, ''kvkk'')', :C1, :WA, :'oldkv'), 'onay tabloya doğrudan yazılamaz');
select t.as_user(:E);
select t.ok((select bool_and(x ->> 'accepted_at' is not null) from jsonb_array_elements(public.client_privacy(:WA, :C1) -> 'consents') x), 'uzman danışanın onay durumunu görür');
select t.throws(format('select public.save_consent_document(%L, ''kvkk'', ''x'', ''y'')', :WA), 'uzman onam metni yazamaz');
select t.as_user(:OA);
select public.save_consent_document(:WA, 'kvkk', 'Klinik A Aydınlatma Metni', 'Klinik A''nın metni') as kv2 \gset
select t.ok((select version = 1 and not is_sample from public.consent_documents where id = :'kv2'), 'klinik kendi metnini yayımlar');
select t.as_user(:C1);
select t.ok((select count(*) = 1 and bool_and(renewed) from public.my_pending_consents(:WA)), 'metin değişince yeniden sorulur');
select t.throws(format('select public.accept_consents(%L, array[%L]::uuid[])', :WA, :'oldkv'), 'eski sürüm onaylanamaz');
select public.accept_consents(:WA, array[:'kv2']::uuid[]);
select public.withdraw_consent(:WA, 'telehealth');
select t.ok((select count(*) = 1 from public.my_pending_consents(:WA) where kind = 'telehealth'), 'geri çekilen onay yeniden istenir');
select t.ok((select count(*) = 1 from public.my_consents(:WA) where withdrawn_at is not null), 'geri çekme kaydı kalır');
select t.as_user(:C3);
select t.ok((select count(*) = 0 from public.my_pending_consents(:WA)), 'üyesi olmadığı klinik onay istemez');
select t.throws(format('select public.client_privacy(%L, %L)', :WA, :C1), 'başka biri onay durumunu göremez');
select t.as_user(:P);
select public.save_consent_document('00000000-0000-4000-d000-000000000000', 'informed', 'Yeni onam', 'Platform metni') as inf2 \gset
select t.ok((select workspace_id is null and version = 2 from public.consent_documents where id = :'inf2'), 'platform metni tüm kliniklerin varsayılanı olur');
select t.as_user(:OB);
select t.throws('select public.save_consent_document(''00000000-0000-4000-d000-000000000000'', ''kvkk'', ''x'', ''y'')', 'klinik platform metnini değiştiremez');
rollback;

begin;
select t.as_user(:C1);
insert into public.mood_entries (workspace_id, mood) values (:WA, 'happy');
select t.ok((public.export_my_data() -> 'hesap' ->> 'e_posta') is not null, 'verilerimi indir hesabı içerir');
select t.ok(jsonb_array_length(public.export_my_data() -> 'duygu_kartlari') >= 1, 'verilerimi indir duygu kartlarını içerir');
select t.ok(public.request_account_deletion() > now() + interval '13 days', 'silme talebi 14 gün sonraya planlanır');
select t.ok(public.cancel_account_deletion(), 'danışan bekleme süresinde vazgeçer');
select public.request_account_deletion();
select t.throws('select public.run_privacy_jobs()', 'zamanlanmış işi kullanıcı çalıştıramaz');
select t.as_user(:OA);
select t.throws('select public.request_account_deletion()', 'klinik sahibi hesabını silemez');
reset role;
update public.account_deletions set scheduled_for = now() - interval '1 minute' where user_id = :C1;
set local role service_role;
select t.ok((public.run_privacy_jobs() ->> 'closed')::int = 1, 'süresi dolan talep hesabı kapatır');
reset role;
select t.ok((select deleted_at is not null and display_name = 'Silinmiş kullanıcı' from public.profiles where id = :C1), 'ad silinir');
select t.ok((select banned_until = 'infinity' and email like 'silindi-%' from auth.users where id = :C1), 'giriş engellenir, e-posta silinir');
select t.ok((select count(*) = 0 from public.mood_entries where client_id = :C1), 'duygu kayıtları silinir');
select t.ok((select count(*) = 1 from public.workspace_members where user_id = :C1 and role = 'client'), 'klinik kaydı saklama süresince kalır');
set local role service_role;
select t.ok((public.run_privacy_jobs() ->> 'purged')::int = 0, 'saklama süresi 0 iken hiçbir şey kendiliğinden silinmez');
reset role;
insert into public.settings (key, scope, workspace_id, value) values ('privacy.retention_years', 'workspace', :WA, '1');
update public.account_deletions set processed_at = now() - interval '2 years' where user_id = :C1;
set local role service_role;
select public.run_privacy_jobs() as pj \gset
select t.ok((:'pj'::jsonb ->> 'purged')::int = 1, 'saklama süresi dolunca hesap silinir');
reset role;
select t.ok((select count(*) = 0 from public.profiles where id = :C1), 'kayıtlar zincirle silinir');
rollback;

-- ===================== Güvenlik düzeltmeleri =====================
begin;
-- İki adımlı giriş sunucuda
insert into auth.mfa_factors (user_id, status) values (:E, 'verified');
select t.as_user(:E);
select t.ok(not internal.mfa_ok(), 'faktörü olan uzman aal1 jetonla geçemez');
select t.throws('select public.check_request()', 'istek öncesi denetim aal1 isteği reddeder');
select set_config('request.path', '/workspace_members', true), set_config('request.method', 'GET', true);
select public.check_request();
select t.ok(true, 'kurulum için üyelik okuması açık kalır');
select set_config('request.path', '/rpc/client_privacy', true);
select t.throws('select public.check_request()', 'kod girilmeden RPC çalışmaz');
select t.ok(not internal.session_note_object_ok(:E || '/x/1.webm'), 'aal1 jetonla ses dosyası açılmaz');
select set_config('request.jwt.claims', json_build_object('sub', :E, 'role', 'authenticated', 'aal', 'aal2')::text, true);
select t.ok(internal.mfa_ok(), 'kodu giren uzman geçer');
select t.as_user(:C1);
select t.ok(internal.mfa_ok(), 'iki adımlı girişi olmayan danışan etkilenmez');
reset role;
insert into public.settings (key, scope, workspace_id, value) values ('security.staff_mfa_required', 'workspace', :WA, 'true');
select t.as_user(:AA);
select t.ok(not internal.mfa_ok(), 'klinik zorunlu tutunca faktörsüz personel geçemez');
select t.as_user(:C1);
select t.ok(internal.mfa_ok(), 'zorunluluk danışanı etkilemez');
select t.as_user(:E);
select t.throws(format('select public.reset_member_mfa(%L, %L)', :WA, :AA), 'uzman başkasının iki adımlı girişini sıfırlayamaz');
select t.as_user(:OA);
select t.throws(format('select public.reset_member_mfa(%L, %L)', :WA, :AA), 'yöneticinin iki adımlı girişini klinik sıfırlayamaz');
select set_config('request.jwt.claims', json_build_object('sub', :OA, 'role', 'authenticated', 'aal', 'aal2')::text, true);
select t.ok(public.reset_member_mfa(:WA, :E) = 1, 'klinik sahibi uzmanın iki adımlı girişini sıfırlar');
reset role;
select t.ok((select count(*) = 1 from public.audit_log where table_name = 'mfa_factors' and row_id = :E::text), 'sıfırlama denetim kaydına yazılır');
rollback;

begin;
-- Onaylar: uzaktan görüşme onayı yalnız görüşmeyi kapatır
delete from public.consents where user_id = :C1;
select t.as_user(:C1);
select t.ok((select count(*) = 2 from public.my_pending_consents(:WA) where blocking), 'aydınlatma ve onam uygulamayı kapatır');
select t.ok((select not blocking from public.my_pending_consents(:WA) where kind = 'telehealth'), 'uzaktan görüşme onayı uygulamayı kapatmaz');
select t.ok((select accept_label = 'Okudum, anladım' from public.my_pending_consents(:WA) where kind = 'kvkk'), 'aydınlatma metni için "okudum" yazısı');
reset role;
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min)
values (:WA, :E, :C1, now() + interval '1 day', 50) returning id as tap \gset
select t.throws(format('insert into internal.call_codes (code_hash, appointment_id, user_id, role, expires_at) values (''h1'', %L, %L, ''client'', now() + interval ''2 minutes'')', :'tap', :C1), 'onaysız danışana görüşme kodu verilmez');
insert into internal.call_codes (code_hash, appointment_id, user_id, role, expires_at) values ('h2', :'tap', :E, 'expert', now() + interval '2 minutes');
select t.ok(true, 'uzman için kod kuralı değişmez');
select t.as_user(:C1);
select public.accept_consents(:WA, array(select document_id from public.my_pending_consents(:WA)));
reset role;
insert into internal.call_codes (code_hash, appointment_id, user_id, role, expires_at) values ('h3', :'tap', :C1, 'client', now() + interval '2 minutes');
select t.ok(true, 'onaylayan danışan görüşmeye girer');
select t.as_user(:C1);
select public.withdraw_consent(:WA, 'telehealth');
select t.ok((select reason like '%Uzaktan Görüşme Onayı%' from public.call_state(:'tap')), 'onay geri çekilince görüşme kapanır');
rollback;

begin;
-- Ses dosyaları ve personel hesabı
select t.as_user(:E);
select t.throws('select public.request_account_deletion()', 'aktif danışanı olan uzman önce devretmeli');
reset role;
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, status)
values (:WA, :E, :C1, now() - interval '3 days', 50, 'completed') returning id as pap \gset
insert into public.session_notes (workspace_id, appointment_id, expert_id, client_id, body)
values (:WA, :'pap', :E, :C1, 'not') returning id as pnote \gset
insert into public.session_note_audio (note_id, expert_id, path, seconds)
values (:'pnote', :E, :E || '/' || :'pnote' || '/1.webm', 30);
insert into public.account_deletions (user_id, scheduled_for, processed_at) values (:C1, now() - interval '3 years', now() - interval '3 years');
insert into public.settings (key, scope, workspace_id, value) values ('privacy.retention_years', 'workspace', :WA, '1');
-- Mesajı olan ama danışanı kalmamış personel hesabı
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000000e9', 'uzman9@test.invalid');
insert into public.workspace_members (workspace_id, user_id, role, status) values (:WA, '00000000-0000-4000-a000-0000000000e9', 'expert', 'suspended');
insert into public.messages (workspace_id, client_id, expert_id, sender_id, body)
values (:WA, :C2, '00000000-0000-4000-a000-0000000000e9', '00000000-0000-4000-a000-0000000000e9', 'merhaba');
insert into public.account_deletions (user_id, scheduled_for, processed_at) values ('00000000-0000-4000-a000-0000000000e9', now(), now());
set local role service_role;
select public.run_privacy_jobs();
reset role;
select t.ok((select count(*) = 1 from internal.storage_trash where path like '%' || :'pnote' || '%'), 'kalıcı silmede ses dosyası silme kuyruğuna girer');
select t.ok((select count(*) = 1 from public.messages where expert_id = '00000000-0000-4000-a000-0000000000e9'), 'saklama süresi dolmadan personelin mesajları silinmez');
set local role service_role;
select t.ok((select count(*) = 1 from public.storage_trash_batch(10)), 'günlük iş silinecek dosyayı alır');
select public.storage_trash_done('session-notes', array(select path from public.storage_trash_batch(10)), false, 'deneme hatası');
reset role;
select t.ok((select attempts = 1 from internal.storage_trash limit 1), 'başarısız silme yeniden denenmek üzere kalır');
set local role service_role;
select public.storage_trash_done('session-notes', array(select path from public.storage_trash_batch(10)), true);
select t.ok((select count(*) = 0 from public.storage_trash_batch(10)), 'silinen dosya kuyruktan çıkar');
reset role;
select t.as_user(:C1);
select t.throws('select public.storage_trash_batch(10)', 'kullanıcı silme kuyruğunu göremez');
rollback;

-- ===== Takvim ve Raporlar =====
begin;
select t.as_user(:OA);
reset role;
insert into auth.users (id, email) values (:E2, 'uzman2.t@test.invalid');
insert into public.workspace_members (workspace_id, user_id, role) values (:WA, :E2, 'expert');
insert into public.experts (user_id, title_code, status) values (:E2, 'clinical_psychologist', 'verified');
select t.as_user(:E2);
select public.set_availability(:WA, '[{"weekday":1,"start":"00:00","end":"23:45"},{"weekday":2,"start":"00:00","end":"23:45"},{"weekday":3,"start":"00:00","end":"23:45"},{"weekday":4,"start":"00:00","end":"23:45"},{"weekday":5,"start":"00:00","end":"23:45"},{"weekday":6,"start":"00:00","end":"23:45"},{"weekday":7,"start":"00:00","end":"23:45"}]');
select t.as_user(:E);
select public.set_availability(:WA, '[{"weekday":1,"start":"00:00","end":"23:45"},{"weekday":2,"start":"00:00","end":"23:45"},{"weekday":3,"start":"00:00","end":"23:45"},{"weekday":4,"start":"00:00","end":"23:45"},{"weekday":5,"start":"00:00","end":"23:45"},{"weekday":6,"start":"00:00","end":"23:45"},{"weekday":7,"start":"00:00","end":"23:45"}]');
-- İzin günleri
select public.book_appointment(:WA, :C1, date_trunc('hour', now()) + interval '3 days', 50) as ka1 \gset
select (public.save_time_off(:WA, :E, date_trunc('hour', now()) + interval '2 days 23 hours', date_trunc('hour', now()) + interval '4 days', 'izin') ->> 'appointments')::int as offn \gset
select t.ok(:offn = 1, 'izin eklenince aralıktaki randevu sayısı bildirilir');
select t.ok((select status = 'scheduled' from public.appointments where id = :'ka1'), 'izin var olan randevuyu iptal etmez');
select t.throws($$select public.book_appointment('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c2', date_trunc('hour', now()) + interval '3 days 5 hours', 50)$$, 'izindeki saate randevu verilemez');
select t.ok(not exists (select 1 from public.available_slots(:E, :WA, 50, (now() + interval '3 days')::date, 1) s
                        where s >= date_trunc('hour', now()) + interval '3 days' and s < date_trunc('hour', now()) + interval '3 days 12 hours'), 'izindeki saatler boş görünmez');
select t.as_user(:E2);
select t.throws(format('select public.save_time_off(%L, %L, now() + interval ''20 days'', now() + interval ''21 days'')', :WA, :E), 'uzman başkasının iznini giremez');
select t.throws(format('select public.save_time_off(%L, null, now() + interval ''20 days'', now() + interval ''21 days'')', :WA), 'kliniği uzman kapatamaz');
select t.as_user(:C1);
select t.ok((select count(*) from public.time_off) = 0, 'danışan izin kayıtlarını görmez');
select t.as_user(:OA);
select (public.save_time_off(:WA, null, date_trunc('day', now()) + interval '40 days', date_trunc('day', now()) + interval '41 days', 'bayram') ->> 'id') as coff \gset
select t.throws($$select public.book_appointment('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c2', date_trunc('day', now()) + interval '40 days 10 hours', 50, '', '00000000-0000-4000-a000-0000000000e2')$$, 'klinik kapalıyken kimseye randevu verilemez');
select public.delete_time_off(:'coff');
-- Tekrarlayan randevu
select t.as_user(:E);
select public.save_time_off(:WA, :E, date_trunc('hour', now()) + interval '16 days 20 hours', date_trunc('hour', now()) + interval '17 days 4 hours');
select public.book_series(:WA, :C1, date_trunc('hour', now()) + interval '10 days', 50, 1, 4, null, 'online', null, null, '', true) as dry \gset
select t.ok((select count(*) = 4 from jsonb_array_elements(:'dry'::jsonb -> 'items'))
            and (:'dry'::jsonb ->> 'booked')::int = 3, 'deneme dört haftayı gösterir, izindeki hafta dolu');
select t.ok((select count(*) = 0 from public.appointments where starts_at > now() + interval '9 days' and expert_id = :E), 'deneme hiçbir şey yazmaz');
select public.book_series(:WA, :C1, date_trunc('hour', now()) + interval '10 days', 50, 1, 4) as ser \gset
select t.ok((select count(*) = 3 from public.appointments where series_id = (:'ser'::jsonb ->> 'series_id')::uuid), 'seri: dolu hafta atlanır, diğerleri verilir');
select t.throws(format('select public.book_series(%L, %L, now() + interval ''60 days'', 50, 1, 99)', :WA, :C1), 'ayardaki sınırdan uzun seri reddedilir');
select t.ok(public.cancel_series((:'ser'::jsonb ->> 'series_id')::uuid) = 3, 'seri tek seferde iptal edilir');
-- Takvim bağlantısı
select public.create_calendar_feed(:WA) as tok \gset
select t.ok(public.my_calendar_feed(:WA) is not null, 'bağlantı oluşturuldu');
select t.as_anon();
select t.ok((public.calendar_feed(:'tok') -> 'events') @> jsonb_build_array(jsonb_build_object('id', :'ka1')), 'takvim randevuyu içerir');
select t.ok(public.calendar_feed(:'tok')::text not like '%Danışan%' and public.calendar_feed(repeat('a', 64)) is null, 'yanlış anahtar boş döner');
select t.throws($$select count(*) from public.calendar_feeds$$, 'anonim bağlantı tablosunu okuyamaz');
select t.as_user(:E);
select public.create_calendar_feed(:WA) as tok2 \gset
select t.as_anon();
select t.ok(public.calendar_feed(:'tok') is null and public.calendar_feed(:'tok2') is not null, 'yenilenen bağlantı eskisini geçersiz kılar');
-- WhatsApp hatırlatma
select t.as_user(:OA);
select public.set_client_phone(:WA, :C1, '0555 111 22 33');
select t.as_user(:E);
select public.appointment_reminder(:'ka1') as rem \gset
select t.ok((:'rem'::jsonb ->> 'phone') = '0555 111 22 33' and (:'rem'::jsonb ->> 'text') like '%saat%', 'hatırlatma metni ve telefon gelir');
select t.ok((select reminded_at is not null and reminded_by = :E from public.appointments where id = :'ka1'), 'hatırlatıldı işareti konur');
select t.as_user(:C2);
select t.throws(format('select public.appointment_reminder(%L)', :'ka1'), 'başkası hatırlatma metni alamaz');
-- Ödeme
select t.as_user(:E);
select t.throws(format('select public.set_appointment_payment(%L, ''paid'', 100)', :'ka1'), 'ödeme takibi varsayılan kapalı');
reset role;
insert into public.settings (key, scope, workspace_id, value) values ('payments.tracking_enabled', 'workspace', :WA, 'true');
select t.as_user(:E);
select public.set_appointment_payment(:'ka1', 'pending', 150000, 'transfer');
select public.set_appointment_payment(:'ka1', 'paid', 150000, 'transfer');
select t.ok((select status = 'paid' and paid_at is not null from public.appointment_payments where appointment_id = :'ka1'), 'ödendi işaretlenir');
select t.as_user(:C1);
select t.ok((select count(*) from public.appointment_payments) = 0, 'danışan ödeme kayıtlarını görmez');
select t.throws(format('select public.set_appointment_payment(%L, ''none'')', :'ka1'), 'danışan ödeme işaretleyemez');
select t.ok(not internal.secretary_perm_default('payments') and internal.secretary_perm_default('cancel'), 'sekreterin ödeme yetkisi varsayılan kapalı');
-- Raporlar
select t.as_user(:E);
reset role;
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, status)
values (:WA, :E, :C1, now() - interval '3 days', 50, 'completed') returning id as past1 \gset
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, status)
values (:WA, :E, :C2, now() - interval '2 days', 50, 'no_show');
insert into public.session_notes (workspace_id, appointment_id, expert_id, client_id, body)
values (:WA, :'past1', :E, :C1, 'devir notu') returning id as tnote \gset
select t.as_user(:E);
select public.report_summary(:WA, (now() - interval '10 days')::date, (now() + interval '10 days')::date) as rep \gset
select t.ok((select (e ->> 'completed')::int = 1 and (e ->> 'no_show')::int = 1 and (e ->> 'paid_kurus')::int = 150000
             and (e ->> 'available_min')::int > 0
             from jsonb_array_elements(:'rep'::jsonb -> 'experts') e), 'uzman kendi raporunu görür');
select t.ok(jsonb_array_length(:'rep'::jsonb -> 'experts') = 1, 'uzman yalnız kendini görür');
select t.throws(format('select public.report_summary(%L, current_date, current_date, %L)', :WA, :E2), 'uzman başkasının raporunu göremez');
select t.throws(format('select public.report_summary(%L, current_date - 400, current_date)', :WA), 'bir yıldan uzun aralık reddedilir');
select t.as_user(:OA);
select t.ok(jsonb_array_length(public.report_summary(:WA, current_date, current_date) -> 'experts') >= 2, 'yönetici tüm uzmanları görür');
select t.as_user(:C1);
select t.throws(format('select public.report_summary(%L, current_date, current_date)', :WA), 'danışan rapor göremez');
-- Anonim ölçek eğilimi
reset role;
select instrument_id as rinst from public.instrument_versions where id = :IV \gset
insert into public.assessment_responses (workspace_id, client_id, instrument_version_id, instrument_id, answers, scores, submitted_at)
select :WA, c, :IV, :'rinst', '{}', jsonb_build_object('total', v), now() - make_interval(days => d)
from (values (:C1::uuid, 20, 5), (:C1::uuid, 10, 1), (:C2::uuid, 18, 5), (:C2::uuid, 16, 1)) x(c, v, d);
select t.as_user(:OA);
select t.ok((select (i ->> 'hidden')::boolean from jsonb_array_elements(public.scale_report(:WA, current_date - 30, current_date) -> 'instruments') i
             where i ->> 'instrument_id' = :'rinst'), 'küçük grup gizlenir');
reset role;
insert into public.assessment_responses (workspace_id, client_id, instrument_version_id, instrument_id, answers, scores, submitted_at)
select :WA, :C4, :IV, :'rinst', '{}', jsonb_build_object('total', v), now() - make_interval(days => d)
from (values (12, 5), (14, 1)) x(v, d);
insert into public.settings (key, scope, workspace_id, value) values ('reports.min_group', 'workspace', :WA, '3');
select t.as_user(:OA);
select public.set_instrument_outcome(:WA, :'rinst', 'lower', 3);
select t.ok((select (i ->> 'clients')::int = 3 and (i ->> 'improved')::int = 1 and (i ->> 'worsened')::int = 0
             and i ->> 'first_avg' is not null
             from jsonb_array_elements(public.scale_report(:WA, current_date - 30, current_date) -> 'instruments') i
             where i ->> 'instrument_id' = :'rinst'), 'eşik geçilince ortalamalar ve iyileşme görünür');
select t.ok(public.scale_report(:WA, current_date - 30, current_date)::text not like '%' || :C1 || '%', 'raporda danışan kimliği yok');
-- Danışan devri
select t.as_user(:E2);
select t.throws(format('select public.transfer_client(%L, %L, %L, %L)', :WA, :C1, :E, :E2), 'başka uzman danışanı kendine çekemez');
select t.as_user(:E);
select t.ok((select jsonb_array_length(o -> 'from') = 1 and jsonb_array_length(o -> 'to') >= 2
             from public.transfer_options(:WA, :C1) o), 'devir seçenekleri gelir');
reset role;
update public.instruments set expert_only = true where id = :'rinst';
select t.as_user(:E);
select public.transfer_client(:WA, :C1, :E, :E2, 'move', true) as tr \gset
select t.ok((:'tr'::jsonb ->> 'moved')::int = 1, 'gelecek randevu yeni uzmana geçer');
select t.ok(not internal.is_my_client(:WA, :C1), 'devreden uzman danışanı artık görmez');
select t.ok((select count(*) from public.session_notes where client_id = :C1) = 1, 'devreden uzman kendi notunu görmeye devam eder');
select t.as_user(:E2);
select t.ok(internal.is_my_client(:WA, :C1), 'yeni uzman danışanı görür');
reset role;
select t.ok((select expert_id = :E from public.assignments where id = :ASG), 'uzmana özel form devirde eski uzmanda kalır');
select t.as_user(:E2);
select t.ok((select expert_id = :E2 from public.enrollments where client_id = :C1 and workspace_id = :WA), 'program kaydı yeni uzmana geçer');
select t.ok((select count(*) = 1 from public.appointments where id = :'past1'), 'yeni uzman geçmiş randevuyu görür');
select t.ok((select body = 'devir notu' from public.session_notes where id = :'tnote'), 'paylaşılan not okunur');
select t.throws(format('select public.save_session_note(%L, ''x'')', :'past1'), 'yeni uzman eski nota yazamaz');
select t.throws(format('select public.set_transfer_note_sharing(%L, false)', :'tr'::jsonb ->> 'id'), 'paylaşımı yalnız devreden uzman değiştirir');
select t.as_user(:E);
select public.set_transfer_note_sharing((:'tr'::jsonb ->> 'id')::uuid, false);
select t.as_user(:E2);
select t.ok((select count(*) from public.session_notes where id = :'tnote') = 0, 'paylaşım kapanınca not okunmaz');
select t.as_user(:OA);
select public.transfer_client(:WA, :C1, :E2, :E, 'cancel', true) as tr2 \gset
select t.ok((select not share_notes from public.client_transfers where id = (:'tr2'::jsonb ->> 'id')::uuid), 'yönetici devrinde notlar paylaşılmaz');
select t.as_user(:E);
select t.ok(internal.is_my_client(:WA, :C1), 'geri devredilen danışan yeniden görünür');
rollback;

-- ===== Danışanı ad ve telefonla kaydetme =====
begin;
select t.as_user(:E);
select public.quick_add_client(:WA, 'Ayşe Deneme', '0555 222 33 44') as qa \gset
select (:'qa'::jsonb ->> 'client_id') as qc, (:'qa'::jsonb ->> 'code') as qcode \gset
select t.ok((:'qa'::jsonb ->> 'text') like '%' || :'qcode' || '%' and (:'qa'::jsonb ->> 'phone') = '0555 222 33 44', 'davet metni kod ve telefonla gelir');
select t.ok(internal.is_my_client(:WA, :'qc'), 'kaydeden uzman danışanı görür');
select t.throws(format('select public.quick_add_client(%L, ''Başka'', ''0555-222-3344'')', :WA), 'aynı telefonla ikinci kayıt reddedilir');
select public.book_appointment(:WA, :'qc'::uuid, date_trunc('hour', now()) + interval '5 days', 50) as qap \gset
select t.ok((public.client_invite_message(:WA, :'qc') ->> 'code') = :'qcode', 'yeniden gönderimde aynı kod kullanılır');
select t.as_user(:C1);
select t.throws(format('select public.quick_add_client(%L, ''X Y'', ''05550000000'')', :WA), 'danışan kayıt açamaz');
select t.as_anon();
select t.ok((public.check_invite(:'qcode') ->> 'name') = 'Ayşe Deneme', 'kod sahibinin adı görünür');
-- Danışan kendi hesabıyla katılır
reset role;
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000000d1', 'ayse@test.invalid');
select t.as_user('00000000-0000-4000-a000-0000000000d1');
select t.ok(public.redeem_invite(:'qcode') = :WA, 'kişiye özel kodla katılır');
select t.ok((select count(*) = 1 from public.appointments where id = :'qap' and client_id = '00000000-0000-4000-a000-0000000000d1'), 'randevu gerçek hesaba geçer');
select t.throws(format('select public.redeem_invite(%L)', :'qcode'), 'kod ikinci kez kullanılamaz');
reset role;
select t.ok(not exists (select 1 from auth.users where id = :'qc'), 'geçici hesap silinir');
select t.ok((select phone = '0555 222 33 44' from public.client_contacts where client_id = '00000000-0000-4000-a000-0000000000d1'), 'telefon gerçek hesaba geçer');
select t.as_user(:E);
select t.ok(internal.is_my_client(:WA, '00000000-0000-4000-a000-0000000000d1'), 'uzman bağı gerçek hesaba geçer');
-- Sekreter: telefonla arama ve varsayılan yetki
select t.ok(not internal.secretary_perm_default('availability'), 'sekreterin uygun saat yetkisi varsayılan kapalı');
select t.as_user(:OA);
reset role;
insert into auth.users (id, email) values (:SE, 'sekreter.q@test.invalid');
insert into public.workspace_members (workspace_id, user_id, role) values (:WA, :SE, 'secretary');
select t.as_user(:SE);
select public.accept_secretary_terms(:WA);
reset role;
update public.secretary_scopes set perms = '{"phone": false}' where secretary_id = :SE;
select t.as_user(:SE);
select t.ok((select count(*) from public.secretary_clients(:WA, '2223344')) = 0, 'telefonu göremeyen sekreter numarayla arayamaz');
reset role;
update public.secretary_scopes set perms = '{}' where secretary_id = :SE;
select t.as_user(:SE);
select t.ok((select count(*) from public.secretary_clients(:WA, '0555 222')) = 1, 'yetkili sekreter numarayla bulur');
select public.quick_add_client(:WA, 'Mehmet Deneme', '05553334455', :E) as qa2 \gset
select t.ok((:'qa2'::jsonb ->> 'client_id') is not null, 'sekreter uzman seçerek kayıt açar');
rollback;

-- ===== Uygun saat türü, klinik saatleri, katılmamış danışanı düzeltme =====
begin;
select t.as_user(:E);
select public.set_availability(:WA, (select jsonb_agg(x) from (
  select jsonb_build_object('weekday', d, 'start', '09:00', 'end', '12:00', 'kind', 'online') x from generate_series(1, 7) d
  union all
  select jsonb_build_object('weekday', d, 'start', '13:00', 'end', '17:00', 'kind', 'in_person') from generate_series(1, 7) d
  union all
  select jsonb_build_object('weekday', d, 'start', '18:00', 'end', '19:00') from generate_series(1, 7) d) q));
select t.ok((select count(*) = 7 from public.expert_availability where expert_id = :E and workspace_id = :WA and kind = 'both'), 'türsüz aralık "ikisi de" olur');
select t.throws(format('select public.set_availability(%L, ''[{"weekday":1,"start":"09:00","end":"10:00","kind":"x"}]'')', :WA), 'geçersiz tür reddedilir');
select t.ok((select bool_and((s at time zone 'Europe/Istanbul')::time < '12:00' or (s at time zone 'Europe/Istanbul')::time >= '18:00') and count(*) > 0
             from public.available_slots(:E, :WA, 50, current_date + 7, 1, null, false, 'online') s), 'çevrim içi boş saatler yalnız çevrim içi ve ortak aralıklardan');
select t.ok((select bool_and((s at time zone 'Europe/Istanbul')::time >= '13:00') and count(*) > 0
             from public.available_slots(:E, :WA, 50, current_date + 7, 1, null, false, 'in_person') s), 'yüz yüze boş saatler yalnız yüz yüze ve ortak aralıklardan');
select t.ok((select count(*) > 0 from public.available_slots(:E, :WA, 50, current_date + 7, 1) s
             where (s at time zone 'Europe/Istanbul')::time < '12:00'), 'tür sorulmazsa bütün aralıklar');
select t.throws(format('select public.set_clinic_hours(%L, ''[]'')', :WA), 'uzman klinik saatini değiştiremez');
select t.as_user(:OA);
select public.set_clinic_hours(:WA, (select jsonb_agg(jsonb_build_object('weekday', d, 'start', '14:00', 'end', '16:00')) from generate_series(1, 7) d));
select t.throws(format('select public.set_clinic_hours(%L, ''[{"weekday":1,"start":"10:00","end":"09:00"}]'')', :WA), 'ters saat reddedilir');
select t.as_user(:E);
select t.ok((select bool_and((s at time zone 'Europe/Istanbul')::time between '14:00' and '15:10') and count(*) > 0
             from public.available_slots(:E, :WA, 50, current_date + 7, 1, null, false, 'in_person') s), 'yüz yüze saatler klinik saatleri içinde');
select t.ok((select count(*) > 0 from public.available_slots(:E, :WA, 50, current_date + 7, 1, null, false, 'online', false) s
             where (s at time zone 'Europe/Istanbul')::time < '12:00'), 'dışarıdan çevrim içi görüşme klinik saatinden etkilenmez');
select t.throws(format('select public.book_appointment(%L, %L, %L, 50, '''', null, ''in_person'')', :WA, :C1,
  ((current_date + 8) + time '13:00') at time zone 'Europe/Istanbul'), 'klinik kapalıyken yüz yüze randevu verilemez');
select t.ok(public.book_appointment(:WA, :C1, ((current_date + 8) + time '14:00') at time zone 'Europe/Istanbul', 50, '', null, 'in_person') is not null, 'klinik açıkken yüz yüze randevu verilir');
select t.ok(public.book_appointment(:WA, :C1, ((current_date + 9) + time '10:00') at time zone 'Europe/Istanbul', 50, '', null, 'online', null, false) is not null, 'dışarıdan çevrim içi randevu her saatte');
-- Katılmamış danışan: adı düzelt, sil
select public.quick_add_client(:WA, 'Yanlis Ad', '0555 999 88 77') as qa \gset
select (:'qa'::jsonb ->> 'client_id') as qc \gset
select public.rename_placeholder_client(:WA, :'qc', 'Doğru Ad');
select t.ok((select display_name = 'Doğru Ad' from public.profiles where id = :'qc'), 'katılmamış danışanın adı düzeltilir');
select t.throws(format('select public.rename_placeholder_client(%L, %L, ''A'')', :WA, :'qc'), 'çok kısa ad reddedilir');
select t.throws(format('select public.rename_placeholder_client(%L, %L, ''Başka Ad'')', :WA, :C1), 'uygulamaya katılmış danışanın adı değiştirilemez');
select public.book_appointment(:WA, :'qc'::uuid, ((current_date + 10) + time '10:00') at time zone 'Europe/Istanbul', 50, '', null, 'online', null, false) as qap \gset
select t.as_user(:C1);
select t.throws(format('select public.delete_placeholder_client(%L, %L)', :WA, :'qc'), 'danışan başkasının kaydını silemez');
select t.as_user(:E);
select public.quick_add_client(:WA, 'Gecmisli Kayit', '0555 999 88 66') as qb \gset
select (:'qb'::jsonb ->> 'client_id') as qbc \gset
select public.book_appointment(:WA, :'qbc'::uuid, ((current_date + 11) + time '10:00') at time zone 'Europe/Istanbul', 50, '', null, 'online', null, false) as qbap \gset
reset role;
update public.appointments set status = 'completed' where id = :'qbap';
select t.as_user(:E);
select t.throws(format('select public.delete_placeholder_client(%L, %L)', :WA, :'qbc'), 'görüşme yapılmış kayıt silinemez');
reset role;
update public.appointments set status = 'scheduled', starts_at = now() - interval '2 hours' where id = :'qbap';
select t.as_user(:E);
select t.throws(format('select public.delete_placeholder_client(%L, %L)', :WA, :'qbc'), 'işaretlenmemiş geçmiş randevusu olan kayıt silinemez');
reset role;
update public.appointments set status = 'cancelled' where id = :'qbap';
insert into public.session_notes (workspace_id, appointment_id, expert_id, client_id, body) values (:WA, :'qbap', :E, :'qbc', 'not');
select t.as_user(:E);
select t.throws(format('select public.delete_placeholder_client(%L, %L)', :WA, :'qbc'), 'görüşme notu olan kayıt silinemez');
select t.ok(public.delete_placeholder_client(:WA, :'qc') = 1, 'yanlış kayıt ileri randevusuyla silinir');
reset role;
select t.ok(not exists (select 1 from auth.users where id = :'qc') and not exists (select 1 from public.appointments where id = :'qap'), 'hesap ve randevu kalmaz');
rollback;

-- ===== Uygulama kapalıyken bildirim (kuyruk) =====
begin;
select t.as_user(:C1);
select t.throws('select public.register_push_token(''bozuk'', ''ios'')', 'geçersiz cihaz adresi reddedilir');
select public.register_push_token('ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]', 'ios');
select t.ok((select count(*) = 1 from public.push_tokens), 'kişi yalnız kendi cihazını görür');
select t.as_user(:E);
select public.register_push_token('ExponentPushToken[eeeeeeeeeeeeeeeeeeeeee]', 'android');
select t.ok((select count(*) = 1 from public.push_tokens), 'uzman da yalnız kendi cihazını görür');
-- Saat 12:00'de randevu: sessiz saat dışında hemen gider
select public.book_appointment(:WA, :C1, date_trunc('day', now() + interval '6 days') + interval '9 hours', 50) as pap \gset
reset role;
select t.ok((select count(*) = 1 from public.push_outbox where user_id = :C1 and kind = 'appointment' and body like 'Yeni randevu: %'), 'randevu verilince danışana bildirim');
select t.ok(not exists (select 1 from public.push_outbox where user_id = :E), 'işlemi yapan uzmana bildirim gitmez');
select t.ok(not exists (select 1 from public.push_outbox o, public.profiles p
                        where p.id = :C1 and char_length(p.display_name) > 2 and o.body ilike '%' || p.display_name || '%'), 'bildirimde danışan adı yok');
select t.as_user(:C1);
select public.cancel_appointment(:'pap', '');
reset role;
select t.ok((select count(*) = 1 from public.push_outbox where user_id = :E and body like 'Randevu iptal edildi:%'), 'danışan iptal edince uzmana bildirim');
-- Kapatılan tür
select t.as_user(:C1);
select public.set_push_mute('message', true);
select t.as_user(:E);
reset role;
insert into public.messages (workspace_id, client_id, expert_id, sender_id, body) values (:WA, :C1, :E, :E, 'merhaba');
select t.ok(not exists (select 1 from public.push_outbox where user_id = :C1 and kind = 'message'), 'kapatılan tür gönderilmez');
insert into public.messages (workspace_id, client_id, expert_id, sender_id, body) values (:WA, :C1, :E, :C1, 'selam');
select t.ok((select body = 'Yeni bir mesajın var' from public.push_outbox where user_id = :E and kind = 'message'), 'mesaj içeriği bildirimde yok');
-- Cihazı olmayana kayıt açılmaz
select t.ok(not exists (select 1 from public.push_outbox where user_id = :C2), 'cihazı olmayana kayıt yok');
-- Sessiz saat: 23:00 → ertesi gün 08:00
select t.ok(internal.after_quiet(:WA, ('2027-01-05 23:00'::timestamp) at time zone 'Europe/Istanbul')
            = ('2027-01-06 08:00'::timestamp) at time zone 'Europe/Istanbul', 'gece bildirimi sabaha ertelenir');
select t.ok(internal.after_quiet(:WA, ('2027-01-05 06:00'::timestamp) at time zone 'Europe/Istanbul')
            = ('2027-01-05 08:00'::timestamp) at time zone 'Europe/Istanbul', 'sabah erken bildirim 08:00''e');
select t.ok(internal.after_quiet(:WA, ('2027-01-05 12:00'::timestamp) at time zone 'Europe/Istanbul')
            = ('2027-01-05 12:00'::timestamp) at time zone 'Europe/Istanbul', 'gündüz hemen');
-- Görüşme hatırlatması bir kez
insert into public.appointments (workspace_id, expert_id, client_id, starts_at, duration_min, created_by)
values (:WA, :E, :C1, now() + interval '14 minutes', 50, :E) returning id as rap \gset
select internal.push_tick();
select internal.push_tick();
select t.ok((select count(*) = 2 from public.push_outbox where kind = 'reminder' and dedupe like 'rem:' || :'rap' || '%'), 'hatırlatma danışana ve uzmana bir kez');
select t.ok(internal.push_tick() = 0, 'pg_net yokken gönderim atlanır');
rollback;

-- ===== Herkese açık randevu sayfası =====
begin;
select t.as_user(:OA);
reset role;
insert into auth.users (id, email) values (:E2, 'uzman2.p@test.invalid');
insert into public.workspace_members (workspace_id, user_id, role) values (:WA, :E2, 'expert');
select slug as wslug from public.workspaces where id = :WA \gset
select t.as_anon();
select t.ok(public.public_booking_info(:'wslug') is null, 'sayfa varsayılan kapalı');
select t.ok((select count(*) = 0 from public.public_slots(:'wslug', :E, 50, 'online')), 'kapalı sayfada boş saat yok');
reset role;
insert into public.settings (key, scope, workspace_id, value) values ('booking.public_enabled', 'workspace', :WA, 'true');
insert into public.settings (key, scope, workspace_id, value) values ('booking.public_min_hours', 'workspace', :WA, '1');
select t.as_user(:E);
select public.set_availability(:WA, (select jsonb_agg(jsonb_build_object('weekday', d, 'start', '09:00', 'end', '18:00')) from generate_series(1, 7) d));
select t.as_anon();
select public.public_booking_info(:'wslug') as pinfo \gset
select (:'pinfo'::jsonb #>> '{kvkk,id}') as pdoc \gset
select t.throws(format('select public.public_request(%L, %L, now() + interval ''3 days'', 50, ''online'', ''Ali Veli'', ''05551112233'')', :'wslug', :E), 'aydınlatma onayı zorunlu');
select t.ok((:'pinfo'::jsonb -> 'experts') @> jsonb_build_array(jsonb_build_object('id', :E)), 'uygun saati olan uzman listelenir');
select t.ok(:'pinfo'::jsonb::text !~* '(phone|client|danisan1|@)', 'herkese açık bilgide danışan ya da iletişim yok');
select min(s) as pslot from public.public_slots(:'wslug', :E, 50, 'online', current_date + 3, 1) s \gset
select t.ok(:'pslot' is not null, 'herkese açık boş saat döner');
select t.throws(format('select public.public_request(%L, %L, %L, 50, ''online'', ''A'', ''05551112233'')', :'wslug', :E, :'pslot'), 'ad zorunlu');
select t.throws(format('select public.public_request(%L, %L, %L, 50, ''online'', ''Ali Veli'', ''123'')', :'wslug', :E, :'pslot'), 'telefon denetlenir');
select t.ok((public.public_request(:'wslug', :E, :'pslot', 50, 'online', 'Bot', '05551112233', '', null, 'dolu') ->> 'ok')::boolean, 'bot alanı dolu: sessizce yok sayılır');
reset role;
select t.ok(not exists (select 1 from public.public_requests), 'bot isteği kaydedilmez');
-- Danışan C1'in telefonu kayıtlıysa da yanıt aynı
insert into public.client_contacts (workspace_id, client_id, phone) values (:WA, :C1, '0555 444 55 66')
  on conflict (workspace_id, client_id) do update set phone = excluded.phone;
select t.as_anon();
select t.ok(public.public_request(:'wslug', :E, :'pslot', 50, 'online', 'Ali Veli', '0555 444 55 66', 'merhaba', :'pdoc') = '{"ok": true}'::jsonb, 'kayıtlı telefonda da aynı yanıt');
select t.throws(format('select public.public_request(%L, %L, %L, 50, ''online'', ''Ayşe Yılmaz'', ''05559998877'', '''', %L)', :'wslug', :E, :'pslot', :'pdoc'), 'aynı saati ikinci kişi alamaz');
select t.ok(not exists (select 1 from public.public_slots(:'wslug', :E, 50, 'online', current_date + 3, 1) s where s = :'pslot'), 'bekleyen istek saati tutar');
select t.throws('select * from public.public_requests', 'ziyaretçi istekleri göremez');
select t.as_user(:C1);
select t.ok((select count(*) = 0 from public.public_requests), 'danışan istekleri göremez');
select t.as_user(:E);
select id as preq from public.public_requests limit 1 \gset
select public.accept_public_request(:'preq') as pacc \gset
select t.ok((:'pacc'::jsonb ->> 'existing')::boolean and (:'pacc'::jsonb ->> 'client_id')::uuid = :C1, 'aynı telefon kayıtlı danışana bağlanır');
select t.ok((select status = 'accepted' and name = '' and phone = '' from public.public_requests where id = :'preq'), 'onaydan sonra istekte kişisel veri kalmaz');
select t.ok(exists (select 1 from public.appointments where id = (:'pacc'::jsonb ->> 'appointment_id')::uuid and client_id = :C1), 'onay randevu verir');
-- Yeni kişi: hesapsız danışan açılır
select max(s) as pslot2 from public.public_slots(:'wslug', :E, 50, 'online', current_date + 4, 1) s \gset
select t.as_anon();
select public.public_request(:'wslug', :E, :'pslot2', 50, 'online', 'Yeni Kişi', '0532 000 11 22', '', :'pdoc');
select t.as_user(:E);
select id as preq2 from public.public_requests where status = 'pending' \gset
select public.accept_public_request(:'preq2') as pacc2 \gset
select t.ok(not (:'pacc2'::jsonb ->> 'existing')::boolean and (:'pacc2'::jsonb ->> 'code') is not null, 'yeni kişi hesapsız danışan olur, davet kodu gelir');
select t.ok(exists (select 1 from public.placeholder_clients where user_id = (:'pacc2'::jsonb ->> 'client_id')::uuid), 'kayıt uygulamaya katılmamış olarak açılır');
-- Ret saati serbest bırakır
select t.as_anon();
select public.public_request(:'wslug', :E, :'pslot2'::timestamptz + interval '1 day', 50, 'online', 'Üçüncü Kişi', '0533 000 11 22', '', :'pdoc');
select t.as_user(:E2);
select t.ok((select count(*) = 0 from public.public_requests), 'başka uzman isteği göremez');
select t.as_user(:E);
select id as preq3 from public.public_requests where status = 'pending' \gset
select public.decline_public_request(:'preq3');
select t.as_anon();
select t.ok(exists (select 1 from public.public_slots(:'wslug', :E, 50, 'online', (:'pslot2'::timestamptz + interval '1 day')::date, 1) s
                    where s = :'pslot2'::timestamptz + interval '1 day'), 'ret saati serbest bırakır');
-- Uzman kendini listeden çıkarır
select t.as_user(:E);
select public.set_my_setting(:WA, 'booking.public_listed', 'false');
select t.as_anon();
select t.ok(not ((public.public_booking_info(:'wslug') -> 'experts') @> jsonb_build_array(jsonb_build_object('id', :E))), 'listeden çıkan uzman görünmez');
select t.ok((select count(*) = 0 from public.public_slots(:'wslug', :E, 50, 'online')), 'listeden çıkan uzmanın saati yok');
-- Yayın öncesi düzeltmeler
reset role;
select t.ok(internal.phone_key('0555 444 55 66') = internal.phone_key('+90 (555) 444-55-66')
            and internal.phone_key('00905554445566') = '5554445566', 'telefon biçimleri aynı anahtara iner');
select t.as_user(:E);
select public.set_my_setting(:WA, 'booking.public_listed', 'true');
select t.throws(format('select public.quick_add_client(%L, ''Aynı Numara'', ''+90 555 444 55 66'', %L)', :WA, :E), 'farklı biçimdeki aynı numara ikinci kez kaydedilmez');
reset role;
insert into public.expert_availability (workspace_id, expert_id, weekday, start_time, end_time)
  select :WA, :E2, d, '09:00', '18:00' from generate_series(1, 7) d;
select t.as_anon();
select max(s) as pslot5 from public.public_slots(:'wslug', :E2, 50, 'online', current_date + 5, 1) s \gset
select public.public_request(:'wslug', :E2, :'pslot5', 50, 'online', 'Ali Veli', '+90 555 444 55 66', '', :'pdoc');
select t.as_user(:E2);
select id as preq5 from public.public_requests where status = 'pending' and expert_id = :E2 \gset
select public.public_request_match(:'preq5') as pm \gset
select t.ok(:'pm'::jsonb ->> 'match' = 'other' and not (:'pm'::jsonb ->> 'can_link')::boolean
            and (:'pm'::jsonb ->> 'name') is null, 'başka uzmanın danışanı: uyarı var, ad gösterilmez');
select t.throws(format('select public.accept_public_request(%L)', :'preq5'), 'uzman başkasının danışanını kendine bağlayamaz');
select public.accept_public_request(:'preq5', true) as pacc5 \gset
select t.ok(not (:'pacc5'::jsonb ->> 'existing')::boolean and (:'pacc5'::jsonb ->> 'client_id')::uuid <> :C1, 'yeni kişi olarak kaydedilebilir');
-- Bot doğrulaması açıkken doğrudan istek reddedilir, sunucu fonksiyonu geçer
reset role;
insert into public.settings (key, scope, value) values ('booking.public_captcha', 'global', 'true');
select t.as_anon();
select t.throws(format('select public.public_request(%L, %L, %L, 50, ''online'', ''Bot Kişi'', ''05557778899'', '''', %L)', :'wslug', :E2, :'pslot5'::timestamptz + interval '1 day', :'pdoc'), 'doğrulama açıkken doğrudan istek reddedilir');
select t.throws(format('select public.public_request_verified(%L, %L, %L, 50, ''online'', ''Bot Kişi'', ''05557778899'', '''', %L, '''', ''1.2.3.4'')', :'wslug', :E2, :'pslot5'::timestamptz + interval '1 day', :'pdoc'), 'ziyaretçi doğrulanmış yolu çağıramaz');
reset role;
set local role service_role;
select t.ok((public.public_request_verified(:'wslug', :E2, :'pslot5'::timestamptz + interval '1 day', 50, 'online', 'Doğrulanmış Kişi', '05557778899', '', :'pdoc', '', '1.2.3.4') ->> 'ok')::boolean, 'doğrulanmış istek alınır');
reset role;
select t.ok((select ip_hash is not null from public.public_requests where expert_id = :E2 and status = 'pending'), 'sunucunun ilettiği IP sınır için kullanılır');
select internal.housekeeping();
select t.ok(true, 'günlük temizlik çalışır');
rollback;

\echo 'TÜM VERİTABANI TESTLERİ GEÇTİ'
