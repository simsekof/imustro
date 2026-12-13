-- Test kurgusu (uydurma veri). Sahip rolüyle (RLS dışında) kurulur; tetikleyiciler çalışır.
-- İki klinik (A, B) + platform. Kiracı ayrımı testleri bu kurguya dayanır.
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'platform@test.invalid'),
  ('00000000-0000-4000-a000-0000000000a1', 'sahip.a@test.invalid'),
  ('00000000-0000-4000-a000-0000000000a2', 'yonetici.a@test.invalid'),
  ('00000000-0000-4000-a000-0000000000e1', 'uzman.a@test.invalid'),
  ('00000000-0000-4000-a000-0000000000c1', 'danisan1.a@test.invalid'),
  ('00000000-0000-4000-a000-0000000000c2', 'danisan2.a@test.invalid'),
  ('00000000-0000-4000-a000-0000000000b1', 'sahip.b@test.invalid'),
  ('00000000-0000-4000-a000-0000000000c3', 'danisan.b@test.invalid'),
  ('00000000-0000-4000-a000-0000000000c4', 'yeni@test.invalid');
insert into public.platform_admins (user_id) values ('00000000-0000-4000-a000-00000000000a');

insert into public.workspaces (id, kind, slug, name) values
  ('00000000-0000-4000-d000-000000000000', 'platform', 'imustro-platform', 'Imustro'),
  ('00000000-0000-4000-d000-00000000000a', 'clinic', 'klinik-a', 'Klinik A'),
  ('00000000-0000-4000-d000-00000000000b', 'clinic', 'klinik-b', 'Klinik B');
insert into public.workspace_branding (workspace_id, display_name, primary_color) values
  ('00000000-0000-4000-d000-00000000000a', 'Klinik A', '#224466'),
  ('00000000-0000-4000-d000-00000000000b', 'Klinik B', '#663322');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-d000-000000000000', '00000000-0000-4000-a000-00000000000a', 'owner'),
  ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000a1', 'owner'),
  ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000a2', 'admin'),
  ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000e1', 'expert'),
  ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c1', 'client'),
  ('00000000-0000-4000-d000-00000000000a', '00000000-0000-4000-a000-0000000000c2', 'client'),
  ('00000000-0000-4000-d000-00000000000b', '00000000-0000-4000-a000-0000000000b1', 'owner'),
  ('00000000-0000-4000-d000-00000000000b', '00000000-0000-4000-a000-0000000000c3', 'client');
insert into public.workspace_invites (workspace_id, code, role, max_uses) values
  ('00000000-0000-4000-d000-00000000000a', 'DAVETA2345', 'client', 1);
insert into public.workspace_invites (workspace_id, code, role, expires_at) values
  ('00000000-0000-4000-d000-00000000000a', 'ESKIKOD234', 'client', now() - interval '1 day');

insert into public.expert_titles (code, name) values ('clinical_psychologist', 'Klinik psikolog');
insert into public.experts (user_id, title_code, status) values
  ('00000000-0000-4000-a000-0000000000e1', 'clinical_psychologist', 'verified');
insert into public.tracks (id, code, name, session_minutes) values
  ('00000000-0000-4000-e000-000000000020', 'short_20', 'Kısa', 20),
  ('00000000-0000-4000-e000-000000000050', 'classic_50', 'Klasik', 50);
insert into public.price_items (code, name) values ('program', '12 haftalık program'), ('extra_week', 'Ek hafta');

-- Kütüphane programı (platform) — Klinik A danışanı bunun üzerinden ilerler.
insert into public.programs (id, workspace_id, code, name, visibility) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-d000-000000000000', 'temel', 'Temel program', 'library');
insert into public.program_versions (id, program_id, version) values
  ('00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000001', 1);
insert into public.modules (id, program_version_id, position, code, title) values
  ('00000000-0000-4000-b000-000000000021', '00000000-0000-4000-b000-000000000011', 1, 'baslangic', 'Başlangıç'),
  ('00000000-0000-4000-b000-000000000022', '00000000-0000-4000-b000-000000000011', 2, 'ileri', 'İleri düzey');
insert into public.weeks (id, program_version_id, module_id, position, title) values
  ('00000000-0000-4000-b000-000000000031', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000021', 1, 'Hafta 1');
insert into public.days (id, program_version_id, week_id, position, offset_days) values
  ('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000031', 1, 0);
insert into public.pages (id, program_version_id, week_id, day_id, position, title, hidden_by_default) values
  ('00000000-0000-4000-b000-000000000051', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000031', '00000000-0000-4000-b000-000000000041', 1, 'Giriş', false),
  ('00000000-0000-4000-b000-000000000052', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000031', null, 2, 'Ek destek', true);
insert into public.blocks (program_version_id, page_id, position, type, props) values
  ('00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000051', 1, 'text', '{"md":"Merhaba"}');
insert into public.rules (program_version_id, name, trigger_event, condition, actions) values
  ('00000000-0000-4000-b000-000000000011', 'Yüksek puan', 'assessment_completed',
   '{"fact":"assessment.x.score","op":"gte","value":15}',
   '[{"type":"show_page","pageId":"00000000-0000-4000-b000-000000000052"},{"type":"alert_expert","severity":"high"}]');
update public.program_versions set status = 'published' where id = '00000000-0000-4000-b000-000000000011';

-- Klinik B'nin özel programı (taslak) ve Klinik A'nın tek seferlik egzersizi.
insert into public.programs (id, workspace_id, code, name) values
  ('00000000-0000-4000-b000-0000000000b1', '00000000-0000-4000-d000-00000000000b', 'ozel_b', 'B özel');
insert into public.program_versions (id, program_id, version) values
  ('00000000-0000-4000-b000-0000000000b2', '00000000-0000-4000-b000-0000000000b1', 1);
insert into public.programs (id, workspace_id, code, name, kind) values
  ('00000000-0000-4000-b000-0000000000a1', '00000000-0000-4000-d000-00000000000a', 'nefes', 'Nefes egzersizi', 'exercise');
insert into public.program_versions (id, program_id, version) values
  ('00000000-0000-4000-b000-0000000000a2', '00000000-0000-4000-b000-0000000000a1', 1);
insert into public.modules (id, program_version_id, position, code, title) values
  ('00000000-0000-4000-b000-0000000000a3', '00000000-0000-4000-b000-0000000000a2', 1, 'tek', 'Tek');
update public.program_versions set status = 'published' where id = '00000000-0000-4000-b000-0000000000a2';

-- Kütüphane ölçeği: 3 seçmeli soru (biri ters), 1 sayı, 1 metin; alt ölçek ve aralıklar.
insert into public.instruments (id, workspace_id, code, name, visibility) values
  ('00000000-0000-4000-f000-000000000001', '00000000-0000-4000-d000-000000000000', 'ornek_olcek', 'Örnek ölçek', 'library');
insert into public.instrument_versions (id, instrument_id, version, definition) values
  ('00000000-0000-4000-f000-000000000011', '00000000-0000-4000-f000-000000000001', 1, '{
    "items": [
      {"id":"q1","text":"Gergin","type":"single_choice","options":[{"value":0,"label":"Hiç"},{"value":1,"label":"Bazen"},{"value":2,"label":"Sık"},{"value":3,"label":"Hep"}]},
      {"id":"q2","text":"Huzurlu","type":"single_choice","reverse":true,"options":[{"value":0,"label":"Hiç"},{"value":1,"label":"Bazen"},{"value":2,"label":"Sık"},{"value":3,"label":"Hep"}]},
      {"id":"q3","text":"Belirtiler","type":"multi_choice","options":[{"value":1,"label":"Uyku"},{"value":2,"label":"İştah"},{"value":4,"label":"Odak"}],"required":false},
      {"id":"q4","text":"Gün puanı","type":"number","min":0,"max":10},
      {"id":"q5","text":"Not","type":"text","required":false}
    ],
    "scoring": {
      "total": {"method":"sum"},
      "subscales": [{"code":"kaygi","name":"Kaygı","method":"mean","items":["q1","q2"]}],
      "bands": [
        {"scale":"total","min":0,"max":9,"label":"Düşük","level":0},
        {"scale":"total","min":10,"max":30,"label":"Yüksek","level":2},
        {"scale":"kaygi","min":2,"max":3,"label":"Belirgin","level":1}
      ]
    }}');
update public.instrument_versions set status = 'published' where id = '00000000-0000-4000-f000-000000000011';

-- Klinik B'nin kendi (özel) ölçeği.
insert into public.instruments (id, workspace_id, code, name) values
  ('00000000-0000-4000-f000-0000000000b1', '00000000-0000-4000-d000-00000000000b', 'b_olcek', 'B ölçeği');
insert into public.instrument_versions (id, instrument_id, version, definition) values
  ('00000000-0000-4000-f000-0000000000b2', '00000000-0000-4000-f000-0000000000b1', 1,
   '{"items":[{"id":"x","text":"?","type":"number","min":0,"max":5}]}');
update public.instrument_versions set status = 'published' where id = '00000000-0000-4000-f000-0000000000b2';

insert into public.enrollments (id, workspace_id, client_id, expert_id, program_version_id, track_id, start_module_id, status) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-00000000000a',
   '00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-0000000000e1',
   '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-e000-000000000020',
   '00000000-0000-4000-b000-000000000021', 'active');
insert into public.enrollment_weeks (enrollment_id, program_version_id, week_id, seq, state) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000031', 1, 'open');
insert into public.journey_events (enrollment_id, type) values ('00000000-0000-4000-c000-000000000001', 'week.opened');
insert into public.assignments (id, workspace_id, client_id, expert_id, instrument_version_id, enrollment_id, show_scores) values
  ('00000000-0000-4000-c000-0000000000a1', '00000000-0000-4000-d000-00000000000a',
   '00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-0000000000e1',
   '00000000-0000-4000-f000-000000000011', '00000000-0000-4000-c000-000000000001', true);

insert into public.settings (key, scope, value, valid_from) values ('reminders.client_nudge_day', 'global', '3', now() - interval '1 day');
insert into public.settings (key, scope, workspace_id, value, valid_from) values
  ('reminders.client_nudge_day', 'workspace', '00000000-0000-4000-d000-00000000000b', '5', now() - interval '1 day');
insert into public.revenue_splits (workspace_id, item_code, expert_share_bp, basis, valid_from) values
  ('00000000-0000-4000-d000-000000000000', 'program', 5000, 'net_of_vat_and_fees', now() - interval '1 day');
