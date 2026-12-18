-- =====================================================================
-- Güvenlik düzeltmeleri (gizlilik paketinin devamı)
--
-- 1) İki adımlı giriş sunucuda: doğrulanmış faktörü olan kişi aal1 jetonla,
--    kliniği zorunlu tutan personel de faktörsüz veri alamaz. Tek merkez:
--    PostgREST'in istek öncesi işlevi (her REST ve RPC isteği, edge function'ların
--    kullanıcı jetonuyla yaptığı istekler dahil) + ses dosyası deposu politikası.
--    Kurulum ve kod girişi Supabase Auth'tan geçer; yalnız menü ve ayar okuması açık.
--    Faktörünü kaybeden personeli yönetici, yöneticiyi platform sıfırlar (denetim kaydı).
-- 2) Onaylar: hangi onayın uygulamayı kapatacağı ayardan (privacy.blocking_consents).
--    Uzaktan görüşme onayı yoksa yalnız görüntülü görüşme kapanır (sunucuda).
--    Onay düğmesinin yazısı metin başına değişebilir ("Okudum, anladım" gibi).
-- 3) Kalıcı silmede ses dosyaları: satır silinirken dosya yolu kuyruğa yazılır,
--    günlük iş Storage API ile siler; başarısızsa sonraki gün yeniden dener.
-- 4) Personel hesabı: gelecek randevusu, bekleyen isteği ya da aktif danışanı olan
--    uzman önce devretmeli. Kalıcı silme personel için de klinik saklama süresine bağlı.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) İki adımlı giriş
-- ---------------------------------------------------------------------
-- Bu istek iki adımlı giriş kuralını karşılıyor mu? Anonim istek kendi kurallarına tabidir.
create function internal.mfa_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return true; end if;
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal1') = 'aal2' then
    return true;
  end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status::text = 'verified') then
    return false;
  end if;
  return not exists (
    select 1 from public.workspace_members m
    where m.user_id = v_uid and m.status = 'active' and m.role <> 'client'
      and internal.ws_setting(m.workspace_id, 'security.staff_mfa_required', 'false') = 'true'::jsonb);
end $$;
grant execute on function internal.mfa_ok() to anon, authenticated, service_role;

-- PostgREST her istekten önce çağırır. Yalnız kurulum ekranının ihtiyacı olan
-- okumalar (üyelik, marka, ayar) açık kalır.
create function public.check_request() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if internal.mfa_ok() then return; end if;
  if coalesce(current_setting('request.method', true), '') = 'GET'
     and coalesce(current_setting('request.path', true), '') in
         ('/workspace_members', '/workspaces', '/workspace_branding', '/settings', '/platform_admins') then
    return;
  end if;
  raise exception 'mfa_required' using errcode = '42501',
    hint = 'İki adımlı doğrulama gerekiyor.';
end $$;
grant execute on function public.check_request() to anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.check_request''';
    notify pgrst, 'reload config';
  end if;
end $$;

-- Ses dosyaları REST'ten değil Storage'dan okunur: kural depo politikasında da geçerli.
create or replace function internal.session_note_object_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.mfa_ok() and exists (
    select 1 from public.session_notes n
    where (storage.foldername(p_name))[1] = (select auth.uid())::text
      and n.id::text = (storage.foldername(p_name))[2]
      and n.expert_id = (select auth.uid())
      and internal.has_ws_role(n.workspace_id, internal.staff_roles())
  );
$$;

-- Faktörünü kaybeden kişinin iki adımlı girişini sıfırlama.
create function public.reset_member_mfa(p_workspace_id uuid, p_user_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if p_user_id = auth.uid() then
    raise exception 'Kendi iki adımlı girişini buradan sıfırlayamazsın.' using errcode = '42501';
  end if;
  if not (internal.is_platform_admin()
          or (internal.has_ws_role(p_workspace_id, internal.manager_roles())
              and exists (select 1 from public.workspace_members m
                          where m.workspace_id = p_workspace_id and m.user_id = p_user_id)
              -- Yöneticiyi (sahip / yönetici) yalnız platform sıfırlar.
              and not internal.is_member_as(p_workspace_id, p_user_id, internal.manager_roles()))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from auth.mfa_factors where user_id = p_user_id;
  get diagnostics v_n = row_count;
  insert into public.audit_log (workspace_id, actor_id, action, table_name, row_id, old_row, new_row)
  values (p_workspace_id, auth.uid(), 'delete', 'mfa_factors', p_user_id::text,
          jsonb_build_object('factors', v_n), null);
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- 2) Onaylar: kapatan onaylar ayardan, uzaktan görüşme onayı yalnız görüşmeyi kapatır
-- ---------------------------------------------------------------------
alter table public.consent_documents
  add column accept_label text check (accept_label is null or char_length(btrim(accept_label)) between 1 and 60);
comment on column public.consent_documents.accept_label is
  'Onay düğmesinin yazısı (boşsa türün varsayılanı: aydınlatma için "Okudum, anladım").';

create function internal.blocking_consent_kinds(p_ws uuid)
returns public.consent_kind[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k::public.consent_kind), '{}')
  from jsonb_array_elements_text(
    internal.ws_setting(p_ws, 'privacy.blocking_consents', '["kvkk","informed"]')) k
  where k in ('kvkk', 'informed', 'telehealth');
$$;

-- Danışanın bu türde geçerli (geri çekilmemiş, güncel sürüm) onayı var mı?
-- Tür bu klinikte istenmiyorsa true.
create function internal.has_consent(p_ws uuid, p_user uuid, p_kind public.consent_kind) returns boolean
language sql stable security definer set search_path = '' as $$
  select not (p_kind = any (internal.required_consent_kinds(p_ws)))
      or exists (select 1 from public.consents c
                 where c.user_id = p_user and c.workspace_id = p_ws and c.withdrawn_at is null
                   and c.document_id = internal.current_consent_doc(p_ws, p_kind));
$$;

drop function public.my_pending_consents(uuid);
create function public.my_pending_consents(p_workspace_id uuid)
returns table (document_id uuid, kind public.consent_kind, version integer, title text, body text,
               is_sample boolean, renewed boolean, blocking boolean, accept_label text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.kind, d.version, d.title, d.body, d.is_sample,
         exists (select 1 from public.consents c
                 where c.user_id = (select auth.uid()) and c.workspace_id = p_workspace_id
                   and c.kind = d.kind) as renewed,
         d.kind = any (internal.blocking_consent_kinds(p_workspace_id)) as blocking,
         coalesce(d.accept_label, case d.kind when 'kvkk' then 'Okudum, anladım'
                                              else 'Okudum, onaylıyorum' end)
  from unnest(internal.required_consent_kinds(p_workspace_id)) k
  join public.consent_documents d on d.id = internal.current_consent_doc(p_workspace_id, k)
  where internal.is_member_as(p_workspace_id, (select auth.uid()), '{client}')
    and not exists (select 1 from public.consents c
                    where c.user_id = (select auth.uid()) and c.workspace_id = p_workspace_id
                      and c.document_id = d.id and c.withdrawn_at is null)
  order by array_position(array['kvkk', 'informed', 'telehealth']::public.consent_kind[], d.kind);
$$;

drop function public.save_consent_document(uuid, public.consent_kind, text, text);
create function public.save_consent_document(p_workspace_id uuid, p_kind public.consent_kind,
                                             p_title text, p_body text, p_accept_label text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target uuid := p_workspace_id;
  v integer;
  new_id uuid;
begin
  if (select kind from public.workspaces where id = p_workspace_id) = 'platform' then
    if not internal.is_platform_admin() then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    target := null;
  elsif not internal.has_ws_role(p_workspace_id, internal.manager_roles()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('consent:' || coalesce(target::text, 'platform') || p_kind::text));
  select coalesce(max(version), 0) + 1 into v from public.consent_documents
  where workspace_id is not distinct from target and kind = p_kind;
  insert into public.consent_documents (workspace_id, kind, version, title, body, accept_label, created_by)
  values (target, p_kind, v, btrim(p_title), btrim(p_body), nullif(btrim(coalesce(p_accept_label, '')), ''),
          auth.uid())
  returning id into new_id;
  return new_id;
end $$;

-- Danışanın görüşme kodu: uzaktan görüşme onayı olmadan verilmez.
create function internal.call_code_consent() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid;
begin
  if new.role = 'client' then
    select workspace_id into v_ws from public.appointments where id = new.appointment_id;
    if not internal.has_consent(v_ws, new.user_id, 'telehealth') then
      raise exception 'Görüntülü görüşme için Uzaktan Görüşme Onayı gerekiyor. Menü › Gizlilik ve güvenlik''ten onaylayabilirsin.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger call_codes_consent before insert on internal.call_codes
  for each row execute function internal.call_code_consent();

-- Dış bağlantı (Zoom vb.) da aynı kurala uyar.
drop function public.call_state(uuid);
create function public.call_state(p_appointment_id uuid)
returns table (can_join boolean, opens_at timestamptz, closes_at timestamptz, reason text,
               provider text, external_url text)
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.appointments;
  w record;
  v_uid uuid := (select auth.uid());
  v_link text;
  v_ok boolean;
  v_consent boolean;
begin
  select * into a from public.appointments where id = p_appointment_id;
  if not found or v_uid is null or v_uid not in (a.expert_id, a.client_id) then
    return query select false, null::timestamptz, null::timestamptz, 'Randevu bulunamadı.', null::text, null::text;
    return;
  end if;
  select * into w from internal.call_window(a);
  v_link := internal.call_link(a);
  v_consent := v_uid <> a.client_id or internal.has_consent(a.workspace_id, v_uid, 'telehealth');
  v_ok := a.status = 'scheduled' and a.mode = 'online' and now() between w.opens_at and w.closes_at
          and (w.enabled or v_link is not null) and v_consent;
  return query select v_ok, w.opens_at, w.closes_at,
    case
      when a.status <> 'scheduled' then 'Bu randevu artık geçerli değil.'
      when a.mode <> 'online' then 'Bu randevu yüz yüze.'
      when not w.enabled and v_link is null then 'Görüntülü görüşme kapalı.'
      when not v_consent then 'Görüntülü görüşme için Uzaktan Görüşme Onayı gerekiyor. Menü › Gizlilik ve güvenlik''ten onaylayabilirsin.'
      when now() < w.opens_at then 'Görüşme henüz açılmadı.'
      when now() > w.closes_at then 'Görüşme süresi doldu.'
    end,
    case when v_link is null then 'imustro' else 'external' end,
    case when v_ok then v_link end;
end $$;

-- ---------------------------------------------------------------------
-- 3) Ses dosyası silme kuyruğu
-- ---------------------------------------------------------------------
create table internal.storage_trash (
  bucket     text not null,
  path       text not null,
  attempts   integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  primary key (bucket, path)
);
comment on table internal.storage_trash is
  'Kalıcı silmede depodan silinecek dosyalar. Günlük iş Storage API ile siler; başarısızsa yeniden dener.';

create function internal.queue_note_audio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Normal not silmede dosyayı uygulama siler; kuyruk yalnız kalıcı (zincirleme) silme için.
  if internal.purging() then
    insert into internal.storage_trash (bucket, path) values ('session-notes', old.path)
    on conflict do nothing;
  end if;
  return old;
end $$;
create trigger session_note_audio_trash after delete on public.session_note_audio
  for each row execute function internal.queue_note_audio();

create function public.storage_trash_batch(p_limit integer default 100)
returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select t.bucket, t.path from internal.storage_trash t
  where t.attempts < 20 order by t.created_at limit least(greatest(p_limit, 1), 1000);
$$;

create function public.storage_trash_done(p_bucket text, p_paths text[], p_ok boolean, p_error text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if p_ok then
    delete from internal.storage_trash where bucket = p_bucket and path = any (p_paths);
  else
    update internal.storage_trash set attempts = attempts + 1, last_error = left(p_error, 500)
    where bucket = p_bucket and path = any (p_paths);
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- 4) Personel hesabı silme
-- ---------------------------------------------------------------------
create or replace function public.request_account_deletion()
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  grace integer := least(greatest(
    (internal.ws_setting(null, 'privacy.deletion_grace_days', '14'))::text::integer, 0), 60);
  v_at timestamptz;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from public.workspace_members
             where user_id = me and role = 'owner' and status = 'active') then
    raise exception 'owner_cannot_delete' using errcode = '22023';
  end if;
  -- Uzman önce danışanlarını devretmeli: gelecek randevu, bekleyen istek ya da aktif program.
  if exists (select 1 from public.appointments
             where expert_id = me and status = 'scheduled' and starts_at > now())
     or exists (select 1 from public.appointment_requests
                where expert_id = me and status = 'pending' and expires_at > now())
     or exists (select 1 from public.enrollments
                where expert_id = me and status in ('pending_intake', 'pending_payment', 'active', 'frozen')) then
    raise exception 'expert_has_clients' using errcode = '22023';
  end if;
  insert into public.account_deletions (user_id, scheduled_for)
  values (me, now() + make_interval(days => grace))
  on conflict (user_id) do nothing;
  select scheduled_for into v_at from public.account_deletions where user_id = me;
  return v_at;
end $$;

create or replace function internal.close_account(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set display_name = 'Silinmiş kullanıcı', deleted_at = now()
  where id = p_user;
  delete from public.client_contacts where client_id = p_user;
  delete from public.mood_entries where client_id = p_user;
  -- Danışan ya da uzman olarak gelecek randevular ve bekleyen istekler kapanır.
  update public.appointments set status = 'cancelled'
  where (client_id = p_user or expert_id = p_user) and status = 'scheduled' and starts_at > now();
  update public.appointment_requests set status = 'withdrawn', decided_at = now()
  where (client_id = p_user or expert_id = p_user) and status = 'pending';
  update public.workspace_members set status = 'suspended'
  where user_id = p_user and role <> 'client';
  update public.consents set withdrawn_at = now() where user_id = p_user and withdrawn_at is null;
  update auth.users set email = 'silindi-' || p_user || '@deleted.invalid',
                        raw_user_meta_data = '{}', banned_until = 'infinity', phone = null
  where id = p_user;
  if to_regclass('auth.identities') is not null then
    execute 'delete from auth.identities where user_id = $1' using p_user;
  end if;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using p_user;
  end if;
  update public.account_deletions set processed_at = now() where user_id = p_user;
end $$;

-- Kalıcı silme: kişinin üye olduğu (her rolde) bütün kliniklerde saklama süresi dolmuş olmalı.
-- Hiçbir klinikte kaydı yoksa hemen silinebilir. Süre 0 = kendiliğinden silme yok.
create or replace function internal.purge_due(p_user uuid, p_closed timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(y > 0 and p_closed + make_interval(years => y) <= now()), true)
  from (select distinct m.workspace_id,
               (internal.ws_setting(m.workspace_id, 'privacy.retention_years', '0'))::text::integer y
        from public.workspace_members m where m.user_id = p_user) s;
$$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function public.reset_member_mfa(uuid, uuid), internal.blocking_consent_kinds(uuid),
  internal.has_consent(uuid, uuid, public.consent_kind), public.my_pending_consents(uuid),
  public.save_consent_document(uuid, public.consent_kind, text, text, text)
from public, anon;
grant execute on function public.reset_member_mfa(uuid, uuid), internal.blocking_consent_kinds(uuid),
  internal.has_consent(uuid, uuid, public.consent_kind), public.my_pending_consents(uuid),
  public.save_consent_document(uuid, public.consent_kind, text, text, text)
to authenticated;
revoke all on function public.call_state(uuid) from public, anon;
grant execute on function public.call_state(uuid) to authenticated;
revoke all on function public.storage_trash_batch(integer), public.storage_trash_done(text, text[], boolean, text)
from public, anon, authenticated;
grant execute on function public.storage_trash_batch(integer), public.storage_trash_done(text, text[], boolean, text)
to service_role;
