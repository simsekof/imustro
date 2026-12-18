-- Yeni üyelik rolü: sekreter. Postgres yeni enum değerini eklendiği işlemde
-- kullandırmadığı için ayrı bir dosyada. Sekreter personel (staff) ya da yönetici
-- rollerine KATILMAZ: bu rollerin açtığı içerik, yanıt ve danışan verisi kapalı kalır.
alter type public.workspace_role add value if not exists 'secretary';
