-- =====================================================================
-- Imustro v1 · Açık tablo yetkileri
--
-- Supabase yeni projelerde SQL ile oluşturulan tablolara API rollerine
-- otomatik yetki vermiyor. Yetkiler burada açıkça verilir; asıl süzme
-- RLS kurallarındadır. Anonim (giriş yapmamış) kullanıcıya hiçbir tablo açılmaz.
-- Yeni tablo ekleyen her migration kendi grant satırlarını da içermelidir
-- (veritabanı testleri varsayılan yetki vermediği için eksik grant'ı yakalar).
-- =====================================================================

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on all tables in schema public from anon;
