-- Gizlilik düzeltmesi: danışanın paylaştığı duygu notlarını yalnız danışanın
-- kendi uzmanı (kaydı ya da ölçek ataması olan uzman) okur. Klinik sahibi ve
-- yöneticisi, danışanın uzmanı değilse bu notları göremez.
drop policy staff_read on public.mood_entries;

create policy staff_read on public.mood_entries for select to authenticated
  using (
    shared
    and client_id = any ((select internal.my_clients())::uuid[])
    and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));
