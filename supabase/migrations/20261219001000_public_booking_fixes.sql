-- Randevu sayfası yayın öncesi düzeltmeler:
-- 1) Kayıtlı danışanla eşleşme onaydan önce gösterilir (public_request_match); başka uzmanın
--    danışanına bağlamak yalnız yöneticide; "yeni kişi olarak kaydet" seçeneği (p_as_new).
-- 2) Telefonlar tek biçimde karşılaştırılır: 0555…, +90 555…, 0090 555… aynı numara.
-- 3) Bot doğrulaması (Cloudflare Turnstile): ayar açıkken istek yalnız doğrulayan sunucu
--    fonksiyonundan (public-booking) gelir; doğrudan çağrı reddedilir.
-- 4) Zamanlayıcının çalışma günlüğü (cron.job_run_details) her gün temizlenir.

-- ---------------------------------------------------------------------
-- 2) Telefon anahtarı
-- ---------------------------------------------------------------------
create function internal.phone_key(p text) returns text
language sql immutable set search_path = '' as $$
  select case when d ~ '^0090[0-9]{10}$' then substr(d, 5)
              when d ~ '^90[0-9]{10}$' then substr(d, 3)
              when d ~ '^0[0-9]{10}$' then substr(d, 2)
              else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') d) x;
$$;

create or replace function public.quick_add_client(p_workspace_id uuid, p_name text, p_phone text,
                                        p_expert_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := internal.clean_phone(p_phone);
  v_staff boolean := internal.has_ws_role(p_workspace_id, internal.staff_roles());
  v_manager boolean := internal.has_ws_role(p_workspace_id, internal.manager_roles());
  v_expert uuid := p_expert_id;
  v_id uuid := gen_random_uuid();
begin
  if v_expert is null and v_staff and not v_manager then v_expert := auth.uid(); end if;
  if not (v_manager
          or (v_staff and v_expert = auth.uid())
          or (internal.secretary_ws_can(p_workspace_id, 'clients')
              and (v_expert is null or internal.secretary_covers(p_workspace_id, v_expert)))) then
    raise exception 'Yeni danışan ekleme yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  if v_expert is not null and not internal.is_member_as(p_workspace_id, v_expert, internal.staff_roles()) then
    raise exception 'Uzman bu klinikte çalışmıyor' using errcode = 'check_violation';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Ad soyad yazın' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.client_contacts cc
             join public.workspace_members m on m.workspace_id = cc.workspace_id and m.user_id = cc.client_id
                                            and m.role = 'client' and m.status = 'active'
             where cc.workspace_id = p_workspace_id
               and internal.phone_key(cc.phone) = internal.phone_key(v_phone)) then
    raise exception 'Bu telefonla kayıtlı bir danışan var' using errcode = 'unique_violation';
  end if;

  -- Giriş yapamayan hesap: e-posta ve şifre yok, kalıcı olarak engelli.
  insert into auth.users (id, raw_user_meta_data, banned_until)
  values (v_id, jsonb_build_object('display_name', v_name, 'placeholder', true), 'infinity');
  perform internal.fill_auth_defaults(v_id);
  update public.profiles set display_name = v_name where id = v_id;
  insert into public.placeholder_clients (user_id, workspace_id, created_by) values (v_id, p_workspace_id, auth.uid());
  insert into public.workspace_members (workspace_id, user_id, role) values (p_workspace_id, v_id, 'client');
  insert into public.client_contacts (workspace_id, client_id, phone, updated_by)
  values (p_workspace_id, v_id, v_phone, auth.uid());
  if v_expert is not null then
    insert into public.client_links (workspace_id, client_id, expert_id, created_by)
    values (p_workspace_id, v_id, v_expert, auth.uid());
  end if;
  return internal.claim_message(p_workspace_id, v_id) || jsonb_build_object('client_id', v_id);
end $$;


-- ---------------------------------------------------------------------
-- 1) Eşleşme
-- ---------------------------------------------------------------------
-- Aynı telefonlu etkin danışan; önce bu uzmanın danışanı.
create function internal.public_match_client(p_ws uuid, p_phone text, p_expert uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select cc.client_id from public.client_contacts cc
  join public.workspace_members m on m.workspace_id = cc.workspace_id and m.user_id = cc.client_id
                                 and m.role = 'client' and m.status = 'active'
  where cc.workspace_id = p_ws and internal.phone_key(cc.phone) = internal.phone_key(p_phone)
  order by p_expert = any (internal.client_experts(p_ws, cc.client_id)) desc
  limit 1;
$$;

-- Onaydan önce: {match: none|same|other, name?, can_link}. same = zaten bu uzmanın danışanı.
-- Ad yalnız danışanı zaten görebilene (aynı uzman ya da yönetici) döner.
create function public.public_request_match(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.public_requests := internal.lock_public_request(p_id);
  v_client uuid := internal.public_match_client(r.workspace_id, r.phone, r.expert_id);
  v_manager boolean := internal.has_ws_role(r.workspace_id, internal.manager_roles());
  v_same boolean;
begin
  if v_client is null then
    return jsonb_build_object('match', 'none', 'can_link', false);
  end if;
  v_same := r.expert_id = any (internal.client_experts(r.workspace_id, v_client));
  return jsonb_build_object(
    'match', case when v_same then 'same' else 'other' end,
    'can_link', v_same or v_manager,
    'name', case when v_same or v_manager
                 then (select p.display_name from public.profiles p where p.id = v_client) end);
end $$;

drop function public.accept_public_request(uuid);
create function public.accept_public_request(p_id uuid, p_as_new boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.public_requests := internal.lock_public_request(p_id);
  v_client uuid;
  v_existing boolean;
  v_onsite boolean;
  v_room uuid;
  v_appt uuid;
begin
  if r.expires_at <= now() or r.starts_at <= now() then
    raise exception 'Bu isteğin süresi doldu' using errcode = 'check_violation';
  end if;
  if not p_as_new then
    v_client := internal.public_match_client(r.workspace_id, r.phone, r.expert_id);
  end if;
  v_existing := v_client is not null;
  -- Başka uzmanın danışanını bu uzmana yalnız yönetici bağlayabilir (görünürlük genişler).
  if v_existing and not internal.has_ws_role(r.workspace_id, internal.manager_roles())
     and not r.expert_id = any (internal.client_experts(r.workspace_id, v_client)) then
    raise exception 'Bu numara klinikte başka bir danışana kayıtlı. Yeni kişi olarak kaydedin ya da yöneticinize bağlatın'
      using errcode = 'check_violation';
  end if;
  if not v_existing then
    v_client := internal.create_placeholder_client(r.workspace_id, r.name, r.phone, r.expert_id);
  elsif not exists (select 1 from public.client_links l where l.workspace_id = r.workspace_id
                    and l.client_id = v_client and l.expert_id = r.expert_id) then
    insert into public.client_links (workspace_id, client_id, expert_id, created_by)
    values (r.workspace_id, v_client, r.expert_id, auth.uid());
  end if;
  perform pg_advisory_xact_lock(hashtext('appt:' || r.expert_id::text));
  perform pg_advisory_xact_lock(hashtext('appt:' || v_client::text));
  if internal.appointment_conflict(r.expert_id, v_client, r.starts_at, r.duration_min, 0, r.id) then
    raise exception 'Bu saat artık dolu; kişiyi arayıp başka saat önerin' using errcode = 'exclusion_violation';
  end if;
  v_onsite := internal.normalize_onsite(r.workspace_id, r.expert_id, r.mode, null);
  v_room := internal.resolve_room(r.workspace_id, r.expert_id, internal.room_needed(r.workspace_id, r.mode, v_onsite),
                                  null, r.starts_at, r.duration_min, null, null);
  v_appt := internal.insert_appointment(r.workspace_id, r.expert_id, v_client, r.starts_at, r.duration_min,
                                        r.note, auth.uid(), r.mode, v_onsite, v_room);
  -- Kişisel veri artık danışan kaydında; istekte yalnız iz kalır.
  update public.public_requests
  set status = 'accepted', decided_at = now(), decided_by = auth.uid(), client_id = v_client,
      appointment_id = v_appt, name = '', phone = '', note = '', ip_hash = null
  where id = r.id;
  -- Davet kodu yalnız uygulamaya katılmamış kayıt için (kayıtlı danışan zaten uygulamada).
  return case when exists (select 1 from public.placeholder_clients pc where pc.user_id = v_client)
              then internal.claim_message(r.workspace_id, v_client) else '{}'::jsonb end
         || jsonb_build_object('client_id', v_client, 'appointment_id', v_appt, 'existing', v_existing);
end $$;

-- ---------------------------------------------------------------------
-- 3) Bot doğrulaması
-- ---------------------------------------------------------------------
drop function public.public_request(text, uuid, timestamptz, integer, text, text, text, text, uuid, text);
create function internal.public_request_core(p_slug text, p_expert uuid, p_starts_at timestamptz, p_duration integer,
                                      p_mode text, p_name text, p_phone text, p_note text,
                                      p_consent uuid, p_hp text, p_ip text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := internal.public_ws(p_slug);
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_digits text := internal.phone_key(p_phone);
  v_ip text := nullif(btrim(coalesce(p_ip, '')), '');
  v_hash text;
  v_doc uuid;
  v_id uuid;
begin
  if v_ws is null then
    raise exception 'Bu sayfa şu an randevu almıyor' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_hp, '') <> '' then
    return jsonb_build_object('ok', true);
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Adınızı ve soyadınızı yazın' using errcode = 'check_violation';
  end if;
  if char_length(v_digits) not between 10 and 15 then
    raise exception 'Telefon numaranızı yazın (ör. 0555 123 45 67)' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(p_note, '')) > 300 then
    raise exception 'Not en çok 300 karakter olabilir' using errcode = 'check_violation';
  end if;
  v_doc := internal.current_consent_doc(v_ws, 'kvkk');
  if v_doc is not null and p_consent is distinct from v_doc then
    raise exception 'Aydınlatma metnini okuyup onaylayın' using errcode = 'check_violation';
  end if;

  perform pg_advisory_xact_lock(hashtext('appt:' || coalesce(p_expert::text, '')));
  -- Kötüye kullanım sınırları: klinik günlük üst sınırı, IP başına günde 5, telefon başına bekleyen 2.
  if (select count(*) from public.public_requests q
      where q.workspace_id = v_ws and q.created_at > now() - interval '1 day')
     >= (internal.ws_setting(v_ws, 'booking.public_daily_cap', '50'))::text::integer then
    raise exception 'Şu an çok fazla istek var; lütfen daha sonra deneyin ya da kliniği arayın'
      using errcode = 'check_violation';
  end if;
  if v_ip is not null then
    v_hash := encode(sha256(convert_to(v_ip || '|' || v_ws::text || '|' || current_date::text, 'UTF8')), 'hex');
    if (select count(*) from public.public_requests q
        where q.workspace_id = v_ws and q.ip_hash = v_hash and q.created_at > now() - interval '1 day') >= 5 then
      raise exception 'Çok fazla istek gönderildi; lütfen daha sonra deneyin' using errcode = 'check_violation';
    end if;
  end if;
  if (select count(*) from public.public_requests q
      where q.workspace_id = v_ws and q.status = 'pending' and q.expires_at > now()
        and internal.phone_key(q.phone) = v_digits) >= 2 then
    raise exception 'Bu numarayla bekleyen istekleriniz var; klinik size dönecek' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.public_slots(p_slug, p_expert, p_duration, p_mode,
                   ((p_starts_at at time zone 'UTC')::date - 1), 3) s where s = p_starts_at) then
    raise exception 'Bu saat artık boş değil; başka bir saat seçin' using errcode = 'exclusion_violation';
  end if;
  insert into public.public_requests (workspace_id, expert_id, starts_at, duration_min, mode, name, phone, note,
                                      consent_doc, expires_at, ip_hash)
  values (v_ws, p_expert, p_starts_at, p_duration, p_mode, v_name, v_phone, btrim(coalesce(p_note, '')), v_doc,
          least(p_starts_at, now() + make_interval(hours =>
            (internal.ws_setting(v_ws, 'booking.request_hours', '24', p_expert))::text::integer)),
          v_hash)
  returning id into v_id;
  perform internal.enqueue_push(p_expert, v_ws, 'appointment', 'Randevu',
    'Web sitesinden randevu isteği: ' || internal.push_when(p_starts_at), '/randevu');
  return jsonb_build_object('ok', true);
end $$;

-- Tarayıcıdan doğrudan çağrı: doğrulama ayarı kapalıyken.
create function public.public_request(p_slug text, p_expert uuid, p_starts_at timestamptz, p_duration integer,
                                      p_mode text, p_name text, p_phone text, p_note text default '',
                                      p_consent uuid default null, p_hp text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if (internal.ws_setting(internal.public_ws(p_slug), 'booking.public_captcha', 'false'))::text::boolean then
    raise exception 'Güvenlik doğrulaması gerekli; sayfayı yenileyin' using errcode = 'insufficient_privilege';
  end if;
  return internal.public_request_core(p_slug, p_expert, p_starts_at, p_duration, p_mode, p_name, p_phone,
                                      p_note, p_consent, p_hp, internal.request_ip());
end $$;

-- Doğrulamayı geçmiş istek: yalnız sunucu fonksiyonu (service_role) çağırır; IP'yi o iletir.
create function public.public_request_verified(p_slug text, p_expert uuid, p_starts_at timestamptz,
                                               p_duration integer, p_mode text, p_name text, p_phone text,
                                               p_note text, p_consent uuid, p_hp text, p_ip text)
returns jsonb
language sql security definer set search_path = '' as $$
  select internal.public_request_core(p_slug, p_expert, p_starts_at, p_duration, p_mode, p_name, p_phone,
                                      p_note, p_consent, p_hp, p_ip);
$$;

-- ---------------------------------------------------------------------
-- 4) Günlük temizlik
-- ---------------------------------------------------------------------
create function internal.housekeeping() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform internal.purge_public_requests();
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$delete from cron.job_run_details where end_time < now() - interval '3 days'$q$;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Aynı adla yeniden planlamak eski işi günceller.
    perform cron.schedule('imustro-public-purge', '17 3 * * *', 'select internal.housekeeping()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function internal.phone_key(text), internal.public_match_client(uuid, text, uuid),
  internal.public_request_core(text, uuid, timestamptz, integer, text, text, text, text, uuid, text, text),
  internal.housekeeping(),
  public.public_request(text, uuid, timestamptz, integer, text, text, text, text, uuid, text),
  public.public_request_verified(text, uuid, timestamptz, integer, text, text, text, text, uuid, text, text),
  public.public_request_match(uuid), public.accept_public_request(uuid, boolean) from public, anon, authenticated;
grant execute on function public.public_request(text, uuid, timestamptz, integer, text, text, text, text, uuid, text)
  to anon, authenticated, service_role;
grant execute on function public.public_request_verified(text, uuid, timestamptz, integer, text, text, text, text,
  uuid, text, text) to service_role;
grant execute on function public.public_request_match(uuid), public.accept_public_request(uuid, boolean)
  to authenticated, service_role;
