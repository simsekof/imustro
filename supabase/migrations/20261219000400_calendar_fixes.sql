-- =====================================================================
-- Takvim ve Raporlar: kullanıcının onayladığı üç düzeltme
-- 1) Devirde uzmana özel formlar (Danışan Öyküsü gibi) eski uzmanda kalır;
--    yeni uzman bu yanıtları göremez. Uzmana özel yanıt yalnız formu gönderen
--    (atamanın) uzmanına açıktır.
-- 2) Ödeme takibi varsayılan kapalı (klinik Ayarlar'dan açar).
-- 3) Tekrarlayan randevunun önizlemesi arayüzde (sunucuda değişiklik yok).
-- =====================================================================

-- Uzmana özel yanıtın sahibi: atamanın uzmanı; atama silinmişse danışanın şimdiki uzmanı.
create function internal.response_owner_is_me(p_assignment uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_assignment is null then p_client = any (internal.my_clients())
              else exists (select 1 from public.assignments a
                           where a.id = p_assignment and a.expert_id = (select auth.uid())) end;
$$;
revoke all on function internal.response_owner_is_me(uuid, uuid) from public;
grant execute on function internal.response_owner_is_me(uuid, uuid) to authenticated, service_role;

drop policy staff_read on public.assessment_responses;
create policy staff_read on public.assessment_responses for select to authenticated
  using (
    shared and (
      (not expert_only and workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]))
      or (not expert_only and client_id = any ((select internal.my_clients())::uuid[])
          and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))
      or (expert_only and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])
          and internal.response_owner_is_me(assignment_id, client_id))));

create or replace function public.transfer_client(p_workspace_id uuid, p_client_id uuid, p_from uuid, p_to uuid,
                                                  p_future text default 'move', p_share_notes boolean default false,
                                                  p_note text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  a public.appointments;
  v_moved integer := 0;
  v_cancelled integer := 0;
  v_buffer integer;
begin
  if not (internal.has_ws_role(p_workspace_id, internal.manager_roles())
          or (p_from = auth.uid() and internal.is_my_client(p_workspace_id, p_client_id))) then
    raise exception 'Bu danışanı devretme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if p_from = p_to or not internal.is_member_as(p_workspace_id, p_to, internal.staff_roles())
     or not internal.is_member_as(p_workspace_id, p_client_id, '{client}') then
    raise exception 'Geçersiz devir' using errcode = 'check_violation';
  end if;
  if coalesce(p_future, '') not in ('move', 'cancel') then
    raise exception 'Geçersiz seçim' using errcode = 'check_violation';
  end if;
  if not (p_from = any (internal.client_experts(p_workspace_id, p_client_id))) then
    raise exception 'Danışan bu uzmanla çalışmıyor' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || p_to::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || p_client_id::text));

  insert into public.client_transfers (workspace_id, client_id, from_expert, to_expert, share_notes, note, created_by)
  values (p_workspace_id, p_client_id, p_from, p_to, p_share_notes and p_from = auth.uid(),
          left(coalesce(p_note, ''), 500), auth.uid())
  returning id into v_id;

  update public.enrollments set expert_id = p_to
  where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from
    and status in ('pending_intake', 'pending_payment', 'active', 'frozen');
  -- Uzmana özel formlar (öykü formu gibi) eski uzmanda kalır.
  update public.assignments s set expert_id = p_to
  where s.workspace_id = p_workspace_id and s.client_id = p_client_id and s.expert_id = p_from and s.status = 'active'
    and not exists (select 1 from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
                    where v.id = s.instrument_version_id and i.expert_only);

  v_buffer := (internal.ws_setting(p_workspace_id, 'sessions.expert_buffer_minutes', '10', p_to))::text::integer;
  for a in select * from public.appointments
           where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from
             and status = 'scheduled' and starts_at > now()
           order by starts_at for update loop
    if p_future = 'move'
       and not internal.appointment_conflict(p_to, p_client_id, a.starts_at, a.duration_min, v_buffer, a.id) then
      update public.appointments set expert_id = p_to, updated_at = now() where id = a.id;
      insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, new_starts_at, note)
      values (a.id, a.workspace_id, auth.uid(), 'rescheduled', a.starts_at, a.starts_at, 'Danışan başka uzmana devredildi');
      v_moved := v_moved + 1;
    else
      update public.appointments set status = 'cancelled', updated_at = now() where id = a.id;
      insert into public.appointment_events (appointment_id, workspace_id, actor_id, kind, old_starts_at, note)
      values (a.id, a.workspace_id, auth.uid(), 'cancelled', a.starts_at, 'Danışan başka uzmana devredildi');
      v_cancelled := v_cancelled + 1;
    end if;
  end loop;
  update public.appointment_requests set status = 'declined'
  where workspace_id = p_workspace_id and client_id = p_client_id and expert_id = p_from and status = 'pending';

  return jsonb_build_object('id', v_id, 'moved', v_moved, 'cancelled', v_cancelled);
end $$;

create or replace function public.set_appointment_payment(p_id uuid, p_status text, p_price_kurus bigint default null,
                                                          p_method text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or not internal.can_act_for(a.workspace_id, a.expert_id, 'payments') then
    raise exception 'Randevu bulunamadı' using errcode = 'no_data_found';
  end if;
  if not (internal.ws_setting(a.workspace_id, 'payments.tracking_enabled', 'false'))::text::boolean then
    raise exception 'Ödeme takibi kapalı (Ayarlar › Ödemeler)' using errcode = 'check_violation';
  end if;
  if p_status = 'none' then
    delete from public.appointment_payments where appointment_id = p_id;
    return;
  end if;
  if p_status not in ('pending', 'paid') or p_price_kurus is null then
    raise exception 'Geçersiz ödeme bilgisi' using errcode = 'check_violation';
  end if;
  insert into public.appointment_payments (appointment_id, workspace_id, expert_id, price_kurus, status, method,
                                           paid_at, updated_by)
  values (p_id, a.workspace_id, a.expert_id, p_price_kurus, p_status, p_method,
          case when p_status = 'paid' then now() end, auth.uid())
  on conflict (appointment_id) do update
    set price_kurus = excluded.price_kurus, status = excluded.status, method = excluded.method,
        paid_at = case when excluded.status = 'paid'
                       then coalesce(public.appointment_payments.paid_at, now()) end,
        expert_id = excluded.expert_id, updated_by = excluded.updated_by, updated_at = now();
end $$;
