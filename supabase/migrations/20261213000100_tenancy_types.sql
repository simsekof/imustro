-- =====================================================================
-- Imustro v2 · Çok kiracılı yapı: tipler
--
-- Ayrı dosya: Postgres, bir enum'a eklenen değerin aynı transaction içinde
-- kullanılmasına izin vermez. Migration'lar dosya başına tek transaction
-- olduğu için yeni ayar kapsamları burada eklenir, sonraki dosyalarda kullanılır.
-- =====================================================================

-- Ayar kapsamları: klinik (çalışma alanı) ve uzman düzeyi.
-- Öncelik sırası kodda (packages/shared/src/settings): proje > program > uzman > çalışma alanı > seans türü > genel.
alter type public.setting_scope add value if not exists 'workspace';
alter type public.setting_scope add value if not exists 'expert';

-- Çalışma alanı = uygulamayı kendi markasıyla kullanan klinik ya da tek başına çalışan uzman.
-- "platform": Imustro'nun kendisi (ortak kütüphaneyi yayınlar, kendi danışanlarına da hizmet verebilir).
create type public.workspace_kind as enum ('platform', 'clinic', 'solo');
create type public.workspace_status as enum ('active', 'suspended');

-- Çalışma alanı içindeki rol. Platform yöneticisi (user_roles.admin) bundan ayrıdır.
--  owner/admin: klinik yönetimi, içerik ve ölçek yazma, tüm danışanlar
--  expert:      yalnız kendine bağlı danışanlar
--  staff:       sekreterya (randevu aşamasında); klinik veriyi görmez
--  client:      danışan
create type public.workspace_role as enum ('owner', 'admin', 'expert', 'staff', 'client');
create type public.member_status as enum ('active', 'removed');

create type public.assessment_assignment_status as enum ('pending', 'completed', 'cancelled');
