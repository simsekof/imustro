\set ON_ERROR_STOP 1
-- Çok kiracılı yapı ve ölçme araçları testleri (uydurma veri, bkz. 10_fixtures.sql)
\set A '''00000000-0000-4000-a000-00000000000a'''
\set K1 '''00000000-0000-4000-9000-0000000000a1'''
\set K2 '''00000000-0000-4000-9000-0000000000a2'''
\set K1O '''00000000-0000-4000-a000-000000000101'''
\set K1E '''00000000-0000-4000-a000-000000000102'''
\set K1E2 '''00000000-0000-4000-a000-000000000103'''
\set K1C '''00000000-0000-4000-a000-000000000104'''
\set K1C2 '''00000000-0000-4000-a000-000000000105'''
\set K2O '''00000000-0000-4000-a000-000000000201'''
\set K2C '''00000000-0000-4000-a000-000000000202'''
\set U '''00000000-0000-4000-a000-000000000301'''
\set LIB '''00000000-0000-4000-d000-000000000011'''
\set LIC '''00000000-0000-4000-d000-000000000012'''
\set PRIV '''00000000-0000-4000-d000-000000000013'''

-- ---------------------------------------------------------------- Ayrım
begin; select t.as_user(:K2O);
select t.ok((select count(*) from public.workspaces) = 1, 'klinik sahibi yalnız kendi çalışma alanını görür');
select t.ok((select count(*) from public.workspace_members where workspace_id = :K1) = 0, 'başka kliniğin üyeleri görünmez');
select t.ok((select count(*) from public.assessments where workspace_id = :K1) = 0, 'başka kliniğin ölçeği görünmez');
select t.ok((select count(*) from public.assessment_versions where id = :PRIV) = 0, 'başka kliniğin ölçek sorusu görünmez');
select t.ok((select count(*) from public.assessments where workspace_id is null) = 2, 'kütüphane ölçekleri her kliniğe açık');
select t.throws($$insert into public.assessment_assignments (workspace_id, client_id, assessment_version_id) values ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000104', '00000000-0000-4000-d000-000000000011')$$, 'başka kliniğin danışanına ölçek atanamaz');
rollback;

begin; select t.as_user(:K1O);
select t.ok((select count(*) from public.workspace_members where workspace_id = :K1) = 5, 'klinik sahibi tüm üyeleri görür');
select t.throws($$insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000301', 'owner')$$, 'klinik yöneticisi sahip ekleyemez');
insert into public.workspace_members (workspace_id, user_id, role) values (:K1, :U, 'staff');
select t.ok((select count(*) from public.workspace_members where user_id = :U) = 1, 'klinik yöneticisi personel ekler');
select t.throws($$insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-4000-9000-0000000000a2', '00000000-0000-4000-a000-000000000301', 'client')$$, 'başka kliniğe üye eklenemez');
select t.throws($$update public.workspace_members set expert_id = '00000000-0000-4000-a000-000000000105' where user_id = '00000000-0000-4000-a000-000000000104'$$, 'sorumlu uzman, alanın uzmanı olmalı');
update public.workspaces set name = 'Klinik A+', branding = '{"primary_color":"#abcdef"}' where id = :K1;
select t.ok((select name from public.workspaces where id = :K1) = 'Klinik A+', 'klinik adını ve markasını değiştirir');
select t.throws($$update public.workspaces set slug = 'baska' where id = '00000000-0000-4000-9000-0000000000a1'$$, 'klinik kısa adını kendisi değiştiremez');
select t.throws($$update public.workspaces set status = 'suspended' where id = '00000000-0000-4000-9000-0000000000a1'$$, 'klinik durumunu kendisi değiştiremez');
select t.throws($$update public.workspaces set branding = '{"primary_color":"kırmızı"}' where id = '00000000-0000-4000-9000-0000000000a1'$$, 'geçersiz marka rengi reddedilir');
select t.throws($$update public.workspaces set branding = '{"script":"x"}' where id = '00000000-0000-4000-9000-0000000000a1'$$, 'bilinmeyen marka alanı reddedilir');
rollback;

begin; select t.as_user(:K1E);
select t.ok((select count(*) from public.workspace_members where role = 'client') = 1, 'uzman yalnız kendi danışanının üyeliğini görür');
select t.ok((select count(*) from public.profiles where id = :K1C) = 1, 'uzman kendi danışanının profilini görür');
select t.ok((select count(*) from public.profiles where id = :K1C2) = 0, 'uzman meslektaşının danışanını görmez');
select t.throws($$insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000301', 'client')$$, 'uzman doğrudan üye ekleyemez');
insert into public.workspace_invites (workspace_id, role, expert_id) values (:K1, 'client', :K1E);
select t.ok((select count(*) from public.workspace_invites where created_by = :K1E) = 2, 'uzman kendine bağlı danışan daveti oluşturur');
select t.throws($$insert into public.workspace_invites (workspace_id, role) values ('00000000-0000-4000-9000-0000000000a1', 'admin')$$, 'uzman yönetici daveti oluşturamaz');
rollback;

-- ---------------------------------------------------------------- Davet ve marka
begin; select t.as_anon();
select t.ok((select name from public.workspace_public('klinik-a')) = 'Klinik A', 'giriş yapmadan klinik adı ve markası okunur');
select t.ok((select branding->>'primary_color' from public.workspace_public('klinik-a')) = '#123456', 'marka rengi döner');
select t.throws($$select * from public.workspaces$$, 'anonim kullanıcı çalışma alanı tablosunu okuyamaz');
select t.throws($$select public.join_workspace('KLINIKADAVET')$$, 'anonim kullanıcı davet kullanamaz');
rollback;

begin; select t.as_user(:U);
select t.ok(public.join_workspace('klinikadavet') = :K1, 'davet koduyla kliniğe katılır (büyük/küçük harf fark etmez)');
select t.ok((select role from public.workspace_members where user_id = :U) = 'client', 'davetteki rol verilir');
select t.ok((select expert_id from public.workspace_members where user_id = :U) = :K1E, 'davetteki sorumlu uzman atanır');
select public.join_workspace('KLINIKADAVET');
select t.as_user(:K1O);
select t.ok((select uses from public.workspace_invites where code = 'KLINIKADAVET') = 1, 'tekrar katılım kullanım saymaz');
select t.as_user(:U);
select t.throws($$select public.join_workspace('SURESIDOLMUS')$$, 'süresi dolan davet reddedilir');
select t.throws($$select public.join_workspace('YOKBOYLEKOD1')$$, 'olmayan davet reddedilir');
rollback;

begin; select t.as_user(:K1O);
select t.throws($$select public.create_workspace('yeni-klinik', 'Yeni', 'clinic', '00000000-0000-4000-a000-000000000101')$$, 'klinik sahibi yeni çalışma alanı açamaz');
select t.as_user(:A);
select public.create_workspace('yeni-klinik', 'Yeni', 'solo', :U) as yeni \gset
select t.ok((select role from public.workspace_members where workspace_id = :'yeni' and user_id = :U) = 'owner', 'platform yöneticisi alan açar, sahibi atanır');
select t.throws($$select public.create_workspace('ikinci-platform', 'X', 'platform', '00000000-0000-4000-a000-00000000000a')$$, 'ikinci platform alanı açılamaz');
rollback;

-- ---------------------------------------------------------------- Ayarlar
begin; select t.as_user(:K1O);
insert into public.settings (key, scope, scope_ref, value) values ('reminders.client_nudge_day', 'workspace', :K1, '2');
select t.ok((select count(*) from public.settings where scope = 'workspace') = 1, 'klinik kendi ayarını yazar');
select t.throws($$insert into public.settings (key, scope, scope_ref, value) values ('reminders.client_nudge_day', 'workspace', '00000000-0000-4000-9000-0000000000a2', '2')$$, 'klinik başka kliniğin ayarını yazamaz');
select t.throws($$insert into public.settings (key, scope, value) values ('reminders.client_nudge_day', 'global', '2')$$, 'klinik genel ayarı değiştiremez');
select t.throws($$insert into public.settings (key, scope, scope_ref, value) values ('reminders.client_nudge_day', 'workspace', 'klinik-a', '2')$$, 'klinik kapsamı uuid ister');
select t.as_user(:K2O);
select t.ok((select count(*) from public.settings where scope = 'workspace') = 0, 'başka kliniğin ayarı görünmez');
select t.as_user(:K1E);
insert into public.settings (key, scope, scope_ref, value) values ('reminders.client_nudge_day', 'expert', :K1E, '4');
select t.ok((select count(*) from public.settings where scope = 'expert') = 1, 'uzman kendi tercihini yazar');
select t.throws($$insert into public.settings (key, scope, scope_ref, value) values ('reminders.client_nudge_day', 'expert', '00000000-0000-4000-a000-000000000103', '4')$$, 'uzman meslektaşının tercihini yazamaz');
rollback;

-- ---------------------------------------------------------------- İçerik kütüphanesi
begin; select t.as_user(:K1O);
select public.copy_program_to_workspace('00000000-0000-4000-b000-000000000011', :K1, 'temel', 'Temel (Klinik A)') as kv \gset
select t.ok((select status from public.program_versions where id = :'kv') = 'draft', 'kütüphane programı kliniğe taslak olarak kopyalanır');
select t.ok((select count(*) from public.pages where program_version_id = :'kv') = 2, 'program içeriği kopyalandı');
update public.blocks set props = '{"md":"Klinik metni"}' where program_version_id = :'kv';
select t.ok((select count(*) from public.blocks where props->>'md' = 'Merhaba') = 1, 'kopya düzenlenince kütüphane değişmez');
update public.blocks set props = '{"md":"x"}' where program_version_id = '00000000-0000-4000-b000-000000000011';
select t.ok((select props->>'md' from public.blocks where program_version_id = '00000000-0000-4000-b000-000000000011') = 'Merhaba', 'klinik kütüphane içeriğini değiştiremez');
select t.throws($$insert into public.programs (code, name) values ('kutuphane', 'X')$$, 'klinik kütüphaneye program ekleyemez');
update public.program_versions set status = 'published' where id = :'kv';
select id as km from public.modules where program_version_id = :'kv' limit 1 \gset
select t.as_user(:K1C);
select t.ok((select count(*) from public.programs where workspace_id = :K1) = 1, 'kliniğin danışanı kliniğe özel programı görür');
select t.as_user(:K2O);
select t.ok((select count(*) from public.programs where workspace_id = :K1) = 0, 'başka klinik kliniğe özel programı görmez');
select t.ok((select count(*) from public.blocks where program_version_id = :'kv') = 0, 'başka klinik kliniğe özel içeriği görmez');
select t.throws($$insert into public.enrollments (workspace_id, client_id, program_version_id, track_code, start_module_id) values ('00000000-0000-4000-9000-0000000000a2', '00000000-0000-4000-a000-000000000202', '$$ || :'kv' || $$', 'short_20', '$$ || :'km' || $$')$$, 'başka kliniğin programına kayıt yapılamaz');
rollback;

-- ---------------------------------------------------------------- Ölçek yazma
begin; select t.as_user(:K1E);
select t.throws($$insert into public.assessments (workspace_id, code, name) values ('00000000-0000-4000-9000-0000000000a1', 'uzman_olcegi', 'X')$$, 'uzman klinik ölçeği oluşturamaz (yönetici oluşturur)');
select t.as_user(:K1O);
select t.throws($$insert into public.assessments (code, name) values ('kutuphane_olcegi', 'X')$$, 'klinik kütüphaneye ölçek ekleyemez');
insert into public.assessments (id, workspace_id, code, name) values ('00000000-0000-4000-d000-0000000000f1', :K1, 'yeni_olcek', 'Yeni');
select t.throws($$insert into public.assessment_versions (assessment_id, version, definition) values ('00000000-0000-4000-d000-0000000000f1', 1, '{"items":[{"id":"q1","type":"choice","text":"S","options":[{"value":0,"label":"A"},{"value":0,"label":"B"}]}]}')$$, 'tekrar eden seçenek değeri reddedilir');
select t.throws($$insert into public.assessment_versions (assessment_id, version, definition) values ('00000000-0000-4000-d000-0000000000f1', 1, '{"items":[{"id":"q1","type":"text","text":"S"}],"scales":[{"code":"t","label":"T","method":"sum","items":["q1"]}]}')$$, 'açık uçlu soru puanlanamaz');
select t.throws($$insert into public.assessment_versions (assessment_id, version, definition) values ('00000000-0000-4000-d000-0000000000f1', 1, '{"items":[{"id":"q1","type":"number","text":"S","min":0,"max":5}],"scales":[{"code":"t","label":"T","method":"sum","items":["q1"],"bands":[{"min":0,"max":3,"label":"a"},{"min":3,"max":5,"label":"b"}]}]}')$$, 'çakışan puan aralığı reddedilir');
select t.throws($$insert into public.assessment_versions (assessment_id, version, definition) values ('00000000-0000-4000-d000-0000000000f1', 1, '{"items":[{"id":"q1","type":"slider","text":"S"}]}')$$, 'bilinmeyen soru türü reddedilir');
insert into public.assessment_versions (id, assessment_id, version, definition) values
  ('00000000-0000-4000-d000-0000000000f2', '00000000-0000-4000-d000-0000000000f1', 1, '{"items":[{"id":"q1","type":"number","text":"S","min":0,"max":5}]}');
update public.assessment_versions set status = 'published' where id = '00000000-0000-4000-d000-0000000000f2';
select t.throws($$update public.assessment_versions set definition = '{"items":[{"id":"q9","type":"number","text":"S","min":0,"max":5}]}' where id = '00000000-0000-4000-d000-0000000000f2'$$, 'yayınlanmış ölçek değiştirilemez');
select t.throws($$delete from public.assessment_versions where id = '00000000-0000-4000-d000-0000000000f2'$$, 'yayınlanmış ölçek silinemez');
select public.copy_assessment_to_workspace(:LIB, :K1, 'ornek_kopya', 'Örnek (uyarlanmış)') as kopya \gset
select t.ok((select status from public.assessment_versions where id = :'kopya') = 'draft', 'kütüphane ölçeği kliniğe taslak kopyalanır');
select t.throws($$select public.copy_assessment_to_workspace('00000000-0000-4000-d000-000000000012', '00000000-0000-4000-9000-0000000000a1', 'lisans_kopya', 'X')$$, 'kopyalanamaz işaretli ölçek kopyalanamaz');
select t.as_user(:K2O);
select t.throws($$select public.copy_assessment_to_workspace('00000000-0000-4000-d000-000000000013', '00000000-0000-4000-9000-0000000000a2', 'calinti', 'X')$$, 'başka kliniğin ölçeği kopyalanamaz');
rollback;

-- ---------------------------------------------------------------- Atama, yanıt, puan
begin; select t.as_user(:K1E);
insert into public.assessment_assignments (id, workspace_id, client_id, assessment_version_id, available_from, due_at, repeat_every_days, repeat_until)
values ('00000000-0000-4000-e000-000000000001', :K1, :K1C, :LIB, now() - interval '1 hour', now() + interval '2 days', 14, now() + interval '60 days');
select t.ok((select assigned_by from public.assessment_assignments where id = '00000000-0000-4000-e000-000000000001') = :K1E, 'atayan kişi otomatik yazılır');
select t.throws($$update public.assessment_assignments set status = 'completed', completed_at = now() where id = '00000000-0000-4000-e000-000000000001'$$, 'uzman atamayı yanıtsız tamamlayamaz');
select t.throws($$insert into public.assessment_assignments (workspace_id, client_id, assessment_version_id) values ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000105', '00000000-0000-4000-d000-000000000011')$$, 'uzman meslektaşının danışanına atayamaz');
insert into public.assessment_assignments (workspace_id, client_id, assessment_version_id) values (:K1, :K1C, :PRIV);
select t.ok((select count(*) from public.assessment_assignments where client_id = :K1C) = 2, 'uzman kliniğin kendi ölçeğini de atar');
select t.as_user(:K1O);
insert into public.assessment_assignments (workspace_id, client_id, assessment_version_id) values (:K1, :K1C2, :LIB);
select t.ok((select count(*) from public.assessment_assignments where client_id = :K1C2) = 1, 'klinik yöneticisi her danışana atar');
select t.as_user(:K2O);
select t.throws($$insert into public.assessment_assignments (workspace_id, client_id, assessment_version_id) values ('00000000-0000-4000-9000-0000000000a2', '00000000-0000-4000-a000-000000000202', '00000000-0000-4000-d000-000000000013')$$, 'başka kliniğin ölçeği atanamaz');

select t.as_user(:K1C);
select t.ok((select count(*) from public.assessment_assignments) = 2, 'danışan kendi atamalarını görür');
select t.ok((select count(*) from public.assessment_versions where id = :LIB) = 1, 'danışan atanan ölçeğin sorularını görür');
select t.throws($$select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 2, "q2": 1}')$$, 'zorunlu soru boş bırakılamaz');
select t.throws($$select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 7, "q2": 1, "q3": 4}')$$, 'seçenek dışı değer reddedilir');
select t.throws($$select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 2, "q2": 1, "q3": 11}')$$, 'aralık dışı sayı reddedilir');
select t.throws($$select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 2, "q2": 1, "q3": 4, "puan": 0}')$$, 'ölçekte olmayan alan reddedilir');
update public.assessment_assignments set status = 'completed', completed_at = now() where id = '00000000-0000-4000-e000-000000000001';
select t.ok((select status from public.assessment_assignments where id = '00000000-0000-4000-e000-000000000001') = 'pending', 'danışan atamayı yanıtsız tamamlayamaz');
select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 2, "q2": 1, "q3": 4, "not": "iyiyim"}') as yanit \gset
select t.ok((select count(*) from public.assessment_responses) = 0, 'paylaşılmayan sonucu danışan göremez');
select t.throws($$select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 0, "q2": 0, "q3": 0}')$$, 'aynı atama iki kez doldurulamaz');
select t.ok((select count(*) from public.assessment_assignments where status = 'pending' and available_from > now()) = 1, 'tekrarlı ölçümde sonraki uygulama açıldı');

select t.as_user(:K1C2);
select t.throws($$select public.submit_assessment('00000000-0000-4000-e000-000000000001', '{"q1": 0, "q2": 0, "q3": 0}')$$, 'başkasının ataması doldurulamaz');

select t.as_user(:K1E);
-- Puan: toplam = q1 (2) + ters q2 (3-1=2) + q3 (4) = 8 → "Yüksek" ve uyarı; ortalama = (2+2)/2 = 2
select t.ok((select (scores->'toplam'->>'score')::numeric from public.assessment_responses where id = :'yanit') = 8, 'toplam puan ters madde çevrilerek hesaplandı');
select t.ok((select scores->'toplam'->>'band' from public.assessment_responses where id = :'yanit') = 'Yüksek', 'puan aralığı belirlendi');
select t.ok((select (scores->'toplam'->>'flag')::boolean from public.assessment_responses where id = :'yanit'), 'yüksek puan uyarı işareti taşır');
select t.ok((select (scores->'ort'->>'score')::numeric from public.assessment_responses where id = :'yanit') = 2, 'ortalama puan hesaplandı');
select t.ok((select count(*) from public.assessment_scale_scores where client_id = :K1C) = 2, 'gelişim görünümü alt ölçek puanlarını verir');
update public.assessment_responses set scores = '{}';
select t.ok((select scores <> '{}' from public.assessment_responses where id = :'yanit'), 'uzman yanıtı değiştiremez');
reset role;
select t.throws($$update public.assessment_responses set scores = '{}'$$, 'yanıt değiştirilemez (tablo sahibi için bile)');
select t.throws($$delete from public.assessment_responses$$, 'yanıt silinemez (tablo sahibi için bile)');
select t.as_user(:K1E);
select t.throws($$update public.assessment_assignments set due_at = now() + interval '9 days' where id = '00000000-0000-4000-e000-000000000001'$$, 'tamamlanmış atamanın tarihi değiştirilemez');
update public.assessment_assignments set share_results_with_client = true where id = '00000000-0000-4000-e000-000000000001';

select t.as_user(:K1C);
select t.ok((select count(*) from public.assessment_responses) = 1, 'uzman paylaşınca danışan sonucunu görür');

select t.as_user(:K1E2);
select t.ok((select count(*) from public.assessment_responses) = 0, 'meslektaş uzman başkasının danışanının yanıtını görmez');
select t.ok((select count(*) from public.assessment_assignments where client_id = :K1C) = 0, 'meslektaş uzman başkasının atamasını görmez');
select t.as_user(:K1O);
select t.ok((select count(*) from public.assessment_responses) = 1, 'klinik yöneticisi kliniğinin yanıtlarını görür');
select t.as_user(:K2O);
select t.ok((select count(*) from public.assessment_responses) = 0, 'başka klinik yanıtları görmez');
select t.ok((select count(*) from public.assessment_scale_scores) = 0, 'başka klinik puanları görmez');
select t.as_user(:A);
select t.ok((select count(*) from public.assessment_responses) = 0, 'platform yöneticisi kliniğin klinik verisini görmez');
select t.ok((select count(*) from public.assessment_assignments) = 0, 'platform yöneticisi kliniğin atamalarını görmez');
rollback;

begin;
select t.ok(internal.score_assessment(
  '{"items":[{"id":"a","type":"choice","text":"x","options":[{"value":1,"label":"1"},{"value":5,"label":"5"}],"reverse":true},{"id":"b","type":"number","text":"y","min":0,"max":9,"required":false}],
    "scales":[{"code":"s","label":"S","method":"mean","items":["a","b"]}]}',
  '{"a": 5}') -> 's' = '{"score": 1, "answered": 1, "band": null, "flag": false}'::jsonb,
  'ters madde min+maks-değer ile çevrilir, boş isteğe bağlı soru ortalamaya girmez');
rollback;

\echo 'ÇOK KİRACILI YAPI VE ÖLÇEK TESTLERİ GEÇTİ'
