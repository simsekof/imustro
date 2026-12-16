-- =====================================================================
-- Mesajlaşmayı her uzman kendisi açar/kapatır (messages.expert_open).
-- Etkin = klinik açık (messages.enabled) VE uzman açık. Varsayılan kapalı:
-- kapalıyken iletişim yalnız randevu erteleme/iptal notuyla olur.
-- Eski mesajlar silinmez; uzman açınca yine görünür.
-- =====================================================================

-- Ayar anında geçerli olsun (aynı işlem içindeki değişiklik de görünür).
create or replace function internal.ws_setting(p_ws uuid, p_key text, p_default jsonb, p_expert uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.value from public.settings s
    where s.key = p_key and s.valid_from <= clock_timestamp()
      and (s.valid_to is null or s.valid_to > clock_timestamp())
      and (s.scope = 'global'
           or (s.scope = 'workspace' and s.workspace_id = p_ws)
           or (s.scope = 'expert' and s.workspace_id = p_ws and s.scope_ref = p_expert))
    order by case s.scope when 'expert' then 0 when 'workspace' then 1 else 2 end, s.valid_from desc
    limit 1
  ), p_default);
$$;

create function internal.messaging_open(p_ws uuid, p_expert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (internal.ws_setting(p_ws, 'messages.enabled', 'true'))::text::boolean
     and (internal.ws_setting(p_ws, 'messages.expert_open', 'false', p_expert))::text::boolean;
$$;

-- Uzman yalnız kendi ayarını değiştirir (önceki satır kapanır, geçmiş kalır).
create function public.set_my_messaging(p_workspace_id uuid, p_open boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Bu ayarı yalnız uzman değiştirebilir' using errcode = 'insufficient_privilege';
  end if;
  update public.settings set valid_to = v_now
  where key = 'messages.expert_open' and scope = 'expert' and workspace_id = p_workspace_id
    and scope_ref = auth.uid() and valid_to is null and valid_from < v_now;
  insert into public.settings (key, scope, workspace_id, scope_ref, value, valid_from, created_by)
  values ('messages.expert_open', 'expert', p_workspace_id, auth.uid(), to_jsonb(p_open), v_now, auth.uid());
end $$;

-- Danışanın uzmanları: mesajlaşma o uzmanda açık mı?
drop function public.my_experts();
create function public.my_experts()
returns table (workspace_id uuid, expert_id uuid, display_name text, messaging boolean)
language sql stable security definer set search_path = '' as $$
  select distinct on (x.workspace_id, x.expert_id) x.workspace_id, x.expert_id, p.display_name,
         internal.messaging_open(x.workspace_id, x.expert_id)
  from (
    select e.workspace_id, e.expert_id from public.enrollments e
      where e.client_id = (select auth.uid()) and e.expert_id is not null
    union select a.workspace_id, a.expert_id from public.assignments a
      where a.client_id = (select auth.uid()) and a.expert_id is not null
    union select a.workspace_id, a.expert_id from public.appointments a
      where a.client_id = (select auth.uid())
  ) x
  join public.profiles p on p.id = x.expert_id
  where internal.is_member_as(x.workspace_id, x.expert_id, internal.staff_roles());
$$;

create or replace function public.send_message(p_workspace_id uuid, p_other_id uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_client uuid;
  v_expert uuid;
  v_id uuid;
begin
  if internal.is_my_client(p_workspace_id, p_other_id) then
    v_expert := auth.uid();
    v_client := p_other_id;
  elsif exists (select 1 from public.my_experts() m
                where m.workspace_id = p_workspace_id and m.expert_id = p_other_id) then
    if not (internal.ws_setting(p_workspace_id, 'messages.client_can_write', 'true'))::text::boolean then
      raise exception 'Bu klinikte danışanlar mesaj yazamıyor' using errcode = 'insufficient_privilege';
    end if;
    v_expert := p_other_id;
    v_client := auth.uid();
  else
    raise exception 'Bu kişiye mesaj gönderemezsiniz' using errcode = 'insufficient_privilege';
  end if;
  if not internal.messaging_open(p_workspace_id, v_expert) then
    raise exception 'Mesajlaşma kapalı. Randevuyu ertelerken ya da iptal ederken not ekleyebilirsiniz.'
      using errcode = 'insufficient_privilege';
  end if;
  insert into public.messages (workspace_id, client_id, expert_id, sender_id, body)
  values (p_workspace_id, v_client, v_expert, auth.uid(), btrim(p_body))
  returning id into v_id;
  return v_id;
end $$;

grant execute on function internal.messaging_open(uuid, uuid), public.set_my_messaging(uuid, boolean),
  public.my_experts()
to authenticated, service_role;
