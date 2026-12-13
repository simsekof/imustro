-- =====================================================================
-- Imustro v2 · Açık yetkiler
--
-- Supabase yeni projelerde SQL ile oluşturulan tablolara API rollerine
-- otomatik yetki vermiyor. Yetkiler burada açıkça verilir; asıl süzme
-- RLS kurallarındadır. Anonim kullanıcıya hiçbir tablo açılmaz; yalnız
-- davet sayfasının marka bilgisi fonksiyonu açıktır.
-- Yeni tablo ekleyen her migration kendi grant satırlarını da içermelidir.
-- =====================================================================

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
revoke all on all tables in schema public from anon;

-- Yardımcı fonksiyonlar RLS içinden çağrılır.
grant execute on all functions in schema internal to authenticated, service_role;

-- İstemciye açık fonksiyonlar: anonim yalnız marka bilgisini okur.
revoke all on function public.create_workspace(public.workspace_kind, text, text) from public, anon;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.create_workspace(public.workspace_kind, text, text) to authenticated, service_role;
grant execute on function public.redeem_invite(text) to authenticated, service_role;
grant execute on function public.workspace_public_info(text) to anon, authenticated, service_role;
