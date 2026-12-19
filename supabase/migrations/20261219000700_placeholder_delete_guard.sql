-- Katılmamış danışan kaydı: saati geçmiş randevusu (işaretlenmemiş olsa da) ya da görüşme notu/sesi
-- varsa silinemez.
create or replace function public.delete_placeholder_client(p_workspace_id uuid, p_client_id uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not internal.placeholder_manage_ok(p_workspace_id, p_client_id) then
    raise exception 'Bu kaydı silemezsiniz' using errcode = 'insufficient_privilege';
  end if;
  -- İşaretlenmemiş olsa da saati geçmiş randevu ya da görüşme notu/sesi varsa kayıt korunur.
  if exists (select 1 from public.appointments a
             where a.client_id = p_client_id
               and (a.status in ('completed', 'no_show') or (a.status <> 'cancelled' and a.starts_at < now())))
     or exists (select 1 from public.session_notes n
                where n.client_id = p_client_id
                  and (n.body <> '' or exists (select 1 from public.session_note_audio s where s.note_id = n.id))) then
    raise exception 'Bu danışanın geçmiş randevusu ya da görüşme notu var; kayıt silinemez (adı düzeltilebilir)'
      using errcode = 'check_violation';
  end if;
  select count(*) into v_n from public.appointments a
  where a.client_id = p_client_id and a.status = 'scheduled' and a.starts_at > now();
  -- Randevu geçmişi (yalnız eklemeye açık) bu yanlış kayıtla birlikte gider.
  perform set_config('imustro.purge', 'on', true);
  delete from public.appointments where client_id = p_client_id;
  delete from public.appointment_requests where client_id = p_client_id;
  delete from public.assignments where client_id = p_client_id;
  delete from public.enrollments where client_id = p_client_id;
  delete from auth.users where id = p_client_id;
  perform set_config('imustro.purge', 'off', true);
  return v_n;
end $$;
