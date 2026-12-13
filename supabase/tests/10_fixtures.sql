-- Test kurgusu (uydurma veri). Süper kullanıcı olarak, RLS dışında kurulur.
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'admin@test.invalid'),
  ('00000000-0000-4000-a000-00000000000e', 'uzman@test.invalid'),
  ('00000000-0000-4000-a000-0000000000c1', 'danisan1@test.invalid'),
  ('00000000-0000-4000-a000-0000000000c2', 'danisan2@test.invalid');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-a000-00000000000a', 'admin'),
  ('00000000-0000-4000-a000-00000000000e', 'expert');

insert into public.expert_titles (code, name) values ('clinical_psychologist', 'Klinik psikolog');
insert into public.experts (user_id, title_code, status) values
  ('00000000-0000-4000-a000-00000000000e', 'clinical_psychologist', 'approved');
insert into public.tracks (code, name, session_minutes) values ('short_20', 'Kısa', 20), ('classic_50', 'Klasik', 50);
insert into public.price_items (code, name) values ('program', '12 haftalık program'), ('extra_week', 'Ek hafta');

insert into public.programs (id, code, name) values ('00000000-0000-4000-b000-000000000001', 'temel', 'Temel program');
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

-- Çalışma alanı üyeliği (platform): kayıttan önce gerekir.
insert into public.workspace_members (workspace_id, user_id, role, expert_id) values
  ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-a000-00000000000a', 'owner', null),
  ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-a000-00000000000e', 'expert', null);
insert into public.workspace_members (workspace_id, user_id, role, expert_id) values
  ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-a000-0000000000c1', 'client', '00000000-0000-4000-a000-00000000000e'),
  ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-a000-0000000000c2', 'client', null);

insert into public.enrollments (id, workspace_id, client_id, expert_id, program_version_id, track_code, start_module_id, status) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-00000000000e',
   '00000000-0000-4000-b000-000000000011', 'short_20', '00000000-0000-4000-b000-000000000021', 'active');
insert into public.enrollment_weeks (enrollment_id, program_version_id, week_id, seq, state) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000011', '00000000-0000-4000-b000-000000000031', 1, 'open');
insert into public.journey_events (enrollment_id, type) values ('00000000-0000-4000-c000-000000000001', 'week.opened');
insert into public.settings (key, scope, value, valid_from) values ('reminders.client_nudge_day', 'global', '3', now() - interval '1 day');
insert into public.revenue_splits (item_code, expert_share_bp, basis, valid_from) values ('program', 5000, 'net_of_vat_and_fees', now() - interval '1 day');

-- ---------------------------------------------------------------------
-- Çok kiracılı kurgu: platform (Imustro) + iki klinik, ölçekler
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000101', 'k1-sahip@test.invalid'),
  ('00000000-0000-4000-a000-000000000102', 'k1-uzman@test.invalid'),
  ('00000000-0000-4000-a000-000000000103', 'k1-uzman2@test.invalid'),
  ('00000000-0000-4000-a000-000000000104', 'k1-danisan@test.invalid'),
  ('00000000-0000-4000-a000-000000000105', 'k1-danisan2@test.invalid'),
  ('00000000-0000-4000-a000-000000000201', 'k2-sahip@test.invalid'),
  ('00000000-0000-4000-a000-000000000202', 'k2-danisan@test.invalid'),
  ('00000000-0000-4000-a000-000000000301', 'yeni@test.invalid');
insert into public.workspaces (id, slug, name, kind, branding) values
  ('00000000-0000-4000-9000-0000000000a1', 'klinik-a', 'Klinik A', 'clinic', '{"primary_color":"#123456","tagline":"Test"}'),
  ('00000000-0000-4000-9000-0000000000a2', 'klinik-b', 'Klinik B', 'clinic', '{}');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000101', 'owner'),
  ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000102', 'expert'),
  ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000103', 'expert'),
  ('00000000-0000-4000-9000-0000000000a2', '00000000-0000-4000-a000-000000000201', 'owner');
insert into public.workspace_members (workspace_id, user_id, role, expert_id) values
  ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000104', 'client', '00000000-0000-4000-a000-000000000102'),
  ('00000000-0000-4000-9000-0000000000a1', '00000000-0000-4000-a000-000000000105', 'client', '00000000-0000-4000-a000-000000000103'),
  ('00000000-0000-4000-9000-0000000000a2', '00000000-0000-4000-a000-000000000202', 'client', null);
insert into public.workspace_invites (workspace_id, code, role, expert_id, max_uses, created_by) values
  ('00000000-0000-4000-9000-0000000000a1', 'KLINIKADAVET', 'client', '00000000-0000-4000-a000-000000000102', 5, '00000000-0000-4000-a000-000000000102'),
  ('00000000-0000-4000-9000-0000000000a1', 'SURESIDOLMUS', 'client', null, null, '00000000-0000-4000-a000-000000000101');
update public.workspace_invites set expires_at = now() - interval '1 day' where code = 'SURESIDOLMUS';

-- Ölçekler: iki kütüphane ölçeği (biri kopyalanamaz) ve Klinik A'nın kendi ölçeği.
insert into public.assessments (id, workspace_id, code, name, copyable) values
  ('00000000-0000-4000-d000-000000000001', null, 'ornek_olcek', 'Örnek ölçek', true),
  ('00000000-0000-4000-d000-000000000002', null, 'lisansli_olcek', 'Lisanslı ölçek', false),
  ('00000000-0000-4000-d000-000000000003', '00000000-0000-4000-9000-0000000000a1', 'klinik_olcegi', 'Klinik A ölçeği', true);
insert into public.assessment_versions (id, assessment_id, version, definition) values
  ('00000000-0000-4000-d000-000000000011', '00000000-0000-4000-d000-000000000001', 1, '{
    "items": [
      {"id": "q1", "type": "choice", "text": "Soru 1", "options": [{"value":0,"label":"Hiç"},{"value":1,"label":"Az"},{"value":2,"label":"Orta"},{"value":3,"label":"Çok"}]},
      {"id": "q2", "type": "choice", "text": "Soru 2 (ters)", "reverse": true, "options": [{"value":0,"label":"Hiç"},{"value":1,"label":"Az"},{"value":2,"label":"Orta"},{"value":3,"label":"Çok"}]},
      {"id": "q3", "type": "number", "text": "0-10 arası", "min": 0, "max": 10},
      {"id": "not", "type": "text", "text": "Eklemek istedikleriniz"}
    ],
    "scales": [
      {"code": "toplam", "label": "Toplam", "method": "sum", "items": ["q1", "q2", "q3"],
       "bands": [{"min": 0, "max": 5, "label": "Düşük"}, {"min": 6, "max": 16, "label": "Yüksek", "flag": true}]},
      {"code": "ort", "label": "Ortalama", "method": "mean", "items": ["q1", "q2"]}
    ]}'),
  ('00000000-0000-4000-d000-000000000012', '00000000-0000-4000-d000-000000000002', 1,
   '{"items":[{"id":"q1","type":"choice","text":"S","options":[{"value":0,"label":"Hayır"},{"value":1,"label":"Evet"}]}],"scales":[{"code":"t","label":"T","method":"sum","items":["q1"]}]}'),
  ('00000000-0000-4000-d000-000000000013', '00000000-0000-4000-d000-000000000003', 1,
   '{"items":[{"id":"q1","type":"choice","text":"S","options":[{"value":0,"label":"Hayır"},{"value":1,"label":"Evet"}]}]}');
update public.assessment_versions set status = 'published';
