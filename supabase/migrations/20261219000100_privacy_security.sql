-- =====================================================================
-- Gizlilik ve güvenlik (KVKK)
--
-- 1) Onam metinleri ve kayıtları: aydınlatma metni, bilgilendirilmiş onam,
--    uzaktan görüşme onayı. Metinler sürümlüdür; klinik kendi metnini yazmazsa
--    platformun metni geçerlidir. Danışan her metnin GEÇERLİ sürümünü ayrı ayrı
--    onaylar; metin değişince yeniden sorulur. Onay geri çekilebilir (kayıt
--    silinmez, withdrawn_at dolar). Kimin hangi sürümü ne zaman onayladığı tutulur.
-- 2) Hesap silme: kullanıcı uygulamadan ister, bekleme süresi (ayar) içinde
--    vazgeçebilir. Süre dolunca hesap kapanır: giriş engellenir, ad / e-posta /
--    telefon silinir, duygu kayıtları silinir, gelecekteki randevular iptal olur.
--    Kliniğin yasal olarak saklaması gereken kayıtlar (randevu, ölçek yanıtı,
--    görüşme notu) klinik saklama süresi dolunca hesapla birlikte silinir.
--    Saklama süresi 0 = kendiliğinden silme yok (avukat süreyi söyleyene kadar).
-- 3) Verilerimi indir: kullanıcının kendi verisi tek JSON olarak. Uzmanın özel
--    görüşme notları dahil değildir.
-- 4) Zamanlanmış iş: public.run_privacy_jobs() günde bir kez GitHub Actions'tan
--    çağrılır (privacy-jobs.yml). Yalnız service_role çalıştırabilir.
-- İki adımlı giriş Supabase Auth'un kendi TOTP özelliğidir (ek tablo yok);
-- kliniğin "zorunlu" ayarı security.staff_mfa_required.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Onam metinleri
-- ---------------------------------------------------------------------
create type public.consent_kind as enum ('kvkk', 'informed', 'telehealth');

create table public.consent_documents (
  id           uuid primary key default gen_random_uuid(),
  -- null = platform metni (klinik kendi metnini yazmadıysa geçerli olan)
  workspace_id uuid references public.workspaces (id) on delete cascade,
  kind         public.consent_kind not null,
  version      integer not null check (version >= 1),
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  body         text not null check (char_length(btrim(body)) between 1 and 50000),
  -- Avukat onayından geçmemiş örnek metin (panelde uyarı gösterilir).
  is_sample    boolean not null default false,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique nulls not distinct (workspace_id, kind, version)
);
comment on table public.consent_documents is
  'Sürümlü onam metinleri. Yeni sürüm = yeni satır; eski sürümler kanıt için kalır.';

alter table public.consent_documents enable row level security;
-- Metinler gizli değildir: üyesi olunan klinikler ve platform metinleri okunur.
create policy read on public.consent_documents for select to authenticated
  using (
    workspace_id is null
    or exists (select 1 from public.workspace_members m
               where m.workspace_id = consent_documents.workspace_id
                 and m.user_id = (select auth.uid()) and m.status = 'active')
    or internal.is_platform_admin()
  );
grant select on public.consent_documents to authenticated;
grant all on public.consent_documents to service_role;

-- Bir klinikte bir türün geçerli metni: kliniğin en yeni sürümü, yoksa platformunki.
create function internal.current_consent_doc(p_ws uuid, p_kind public.consent_kind)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select d.id from public.consent_documents d
     where d.workspace_id = p_ws and d.kind = p_kind order by d.version desc limit 1),
    (select d.id from public.consent_documents d
     where d.workspace_id is null and d.kind = p_kind order by d.version desc limit 1));
$$;

-- Bu klinikte danışandan istenen onam türleri (ayar: privacy.consent_kinds).
create function internal.required_consent_kinds(p_ws uuid)
returns public.consent_kind[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k::public.consent_kind), '{}')
  from jsonb_array_elements_text(
    internal.ws_setting(p_ws, 'privacy.consent_kinds', '["kvkk","informed","telehealth"]')) k
  where k in ('kvkk', 'informed', 'telehealth');
$$;

create table public.consents (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  document_id  uuid not null references public.consent_documents (id) on delete restrict,
  kind         public.consent_kind not null,
  accepted_at  timestamptz not null default now(),
  withdrawn_at timestamptz
);
create unique index consents_active_uq on public.consents (user_id, workspace_id, document_id)
  where withdrawn_at is null;
create index consents_ws_user_idx on public.consents (workspace_id, user_id);
comment on table public.consents is
  'Kim, hangi metin sürümünü, ne zaman onayladı / geri çekti. Yalnız RPC ile yazılır.';

alter table public.consents enable row level security;
create policy own_read on public.consents for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.consents to authenticated;
grant all on public.consents to service_role;

-- Örnek platform metinleri (avukat yazana kadar).
insert into public.consent_documents (workspace_id, kind, version, title, body, is_sample) values
  (null, 'kvkk', 1, 'Kişisel Verilerin İşlenmesine İlişkin Aydınlatma Metni',
   'ÖRNEK METİN, avukat onayı gerekir.' || E'\n\n' ||
   'Bu metin, kişisel verilerinizin (kimlik, iletişim ve sağlık verileri) hangi amaçlarla, '
   'hangi hukuki sebeplere dayanılarak işlendiğini, kimlere aktarılabileceğini ve 6698 sayılı '
   'KVKK''nın 11. maddesindeki haklarınızı anlatır. Veri sorumlusu, hizmet aldığınız klinik '
   'ya da uzmandır.', true),
  (null, 'informed', 1, 'Bilgilendirilmiş Onam Formu',
   'ÖRNEK METİN, avukat onayı gerekir.' || E'\n\n' ||
   'Psikolojik danışmanlık / terapi sürecinin nasıl işlediğini, gizliliğin sınırlarını '
   '(ör. kendinize ya da başkasına zarar verme riski), olası yararları ve sınırlılıkları '
   'okudum; sorularımı uzmanıma sorabileceğimi biliyorum.', true),
  (null, 'telehealth', 1, 'Uzaktan Görüşme Onayı',
   'ÖRNEK METİN, avukat onayı gerekir.' || E'\n\n' ||
   'Görüntülü görüşmelerin internet üzerinden yapıldığını, görüşmelerin kaydedilmediğini, '
   'bağlantı sorunlarında ne yapılacağını ve acil durumlarda 112''yi aramam gerektiğini '
   'biliyorum. Görüşmeye sessiz ve kimsenin duymayacağı bir yerden katılacağım.', true);

-- Danışanın bu klinikte henüz onaylamadığı geçerli metinler.
create function public.my_pending_consents(p_workspace_id uuid)
returns table (document_id uuid, kind public.consent_kind, version integer, title text, body text,
               is_sample boolean, renewed boolean)
language sql stable security definer set search_path = '' as $$
  select d.id, d.kind, d.version, d.title, d.body, d.is_sample,
         exists (select 1 from public.consents c
                 where c.user_id = (select auth.uid()) and c.workspace_id = p_workspace_id
                   and c.kind = d.kind) as renewed
  from unnest(internal.required_consent_kinds(p_workspace_id)) k
  join public.consent_documents d on d.id = internal.current_consent_doc(p_workspace_id, k)
  where internal.is_member_as(p_workspace_id, (select auth.uid()), '{client}')
    and not exists (select 1 from public.consents c
                    where c.user_id = (select auth.uid()) and c.workspace_id = p_workspace_id
                      and c.document_id = d.id and c.withdrawn_at is null)
  order by array_position(array['kvkk', 'informed', 'telehealth']::public.consent_kind[], d.kind);
$$;

create function public.accept_consents(p_workspace_id uuid, p_document_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.consent_documents;
  n integer := 0;
begin
  if me is null or not internal.is_member_as(p_workspace_id, me, '{client}') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  for d in select * from public.consent_documents where id = any (p_document_ids) loop
    -- Yalnız bu klinikte GEÇERLİ olan sürüm onaylanabilir.
    if internal.current_consent_doc(p_workspace_id, d.kind) is distinct from d.id then
      raise exception 'consent_outdated' using errcode = '22023';
    end if;
    insert into public.consents (user_id, workspace_id, document_id, kind)
    values (me, p_workspace_id, d.id, d.kind)
    on conflict (user_id, workspace_id, document_id) where withdrawn_at is null do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create function public.withdraw_consent(p_workspace_id uuid, p_kind public.consent_kind)
returns void language sql security definer set search_path = '' as $$
  update public.consents set withdrawn_at = now()
  where user_id = (select auth.uid()) and workspace_id = p_workspace_id
    and kind = p_kind and withdrawn_at is null;
$$;

-- Kendi onaylarım (Menü > Onaylarım).
create function public.my_consents(p_workspace_id uuid)
returns table (kind public.consent_kind, title text, version integer, accepted_at timestamptz,
               withdrawn_at timestamptz, is_current boolean)
language sql stable security definer set search_path = '' as $$
  select c.kind, d.title, d.version, c.accepted_at, c.withdrawn_at,
         d.id = internal.current_consent_doc(p_workspace_id, c.kind)
  from public.consents c join public.consent_documents d on d.id = c.document_id
  where c.user_id = (select auth.uid()) and c.workspace_id = p_workspace_id
  order by c.accepted_at desc;
$$;

-- Klinik yöneticisi yeni sürüm yayımlar. Platform alanından yazılan metin
-- tüm kliniklerin varsayılanı olur (workspace_id null).
create function public.save_consent_document(p_workspace_id uuid, p_kind public.consent_kind,
                                             p_title text, p_body text)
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
  -- Aynı anda iki kayıt aynı sürüm numarasını almasın.
  perform pg_advisory_xact_lock(hashtext('consent:' || coalesce(target::text, 'platform') || p_kind::text));
  select coalesce(max(version), 0) + 1 into v from public.consent_documents
  where workspace_id is not distinct from target and kind = p_kind;
  insert into public.consent_documents (workspace_id, kind, version, title, body, created_by)
  values (target, p_kind, v, btrim(p_title), btrim(p_body), auth.uid())
  returning id into new_id;
  return new_id;
end $$;

-- ---------------------------------------------------------------------
-- 2) Hesap silme
-- ---------------------------------------------------------------------
alter table public.profiles add column deleted_at timestamptz;

create table public.account_deletions (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  requested_at  timestamptz not null default now(),
  scheduled_for timestamptz not null,
  processed_at  timestamptz
);
comment on table public.account_deletions is
  'Silme talepleri. processed_at dolunca hesap kapanmıştır; saklama süresi dolunca kullanıcı tamamen silinir.';
alter table public.account_deletions enable row level security;
create policy own_read on public.account_deletions for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.account_deletions to authenticated;
grant all on public.account_deletions to service_role;

create function public.request_account_deletion()
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  grace integer := least(greatest(
    (internal.ws_setting(null, 'privacy.deletion_grace_days', '14'))::text::integer, 0), 60);
  v_at timestamptz;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  -- Klinik sahibi hesabını silmeden önce sahipliği devretmeli.
  if exists (select 1 from public.workspace_members
             where user_id = me and role = 'owner' and status = 'active') then
    raise exception 'owner_cannot_delete' using errcode = '22023';
  end if;
  insert into public.account_deletions (user_id, scheduled_for)
  values (me, now() + make_interval(days => grace))
  on conflict (user_id) do nothing;
  select scheduled_for into v_at from public.account_deletions where user_id = me;
  return v_at;
end $$;

create function public.cancel_account_deletion()
returns boolean language sql security definer set search_path = '' as $$
  with d as (delete from public.account_deletions
             where user_id = (select auth.uid()) and processed_at is null returning 1)
  select exists (select 1 from d);
$$;

-- Hesabı kapatır (bekleme süresi dolunca). Klinik kayıtları burada silinmez.
create function internal.close_account(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set display_name = 'Silinmiş kullanıcı', deleted_at = now()
  where id = p_user;
  delete from public.client_contacts where client_id = p_user;
  delete from public.mood_entries where client_id = p_user;
  update public.appointments set status = 'cancelled'
  where client_id = p_user and status = 'scheduled' and starts_at > now();
  update public.appointment_requests set status = 'withdrawn', decided_at = now()
  where client_id = p_user and status = 'pending';
  -- Personel üyelikleri kapanır; danışan üyeliği klinik kaydı için kalır.
  update public.workspace_members set status = 'suspended'
  where user_id = p_user and role <> 'client';
  update public.consents set withdrawn_at = now() where user_id = p_user and withdrawn_at is null;
  -- Giriş: e-posta / ad silinir, hesap süresiz engellenir, oturumlar kapanır.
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

-- Kapanmış hesabın tamamen silinme zamanı geldi mi? Kullanıcının danışan olduğu
-- her klinikte saklama süresi (yıl) dolmuş olmalı. Süre 0 = kendiliğinden silme yok.
create function internal.purge_due(p_user uuid, p_closed timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(
           y > 0 and p_closed + make_interval(years => y) <= now()), true)
  from (select (internal.ws_setting(m.workspace_id, 'privacy.retention_years', '0'))::text::integer y
        from public.workspace_members m
        where m.user_id = p_user and m.role = 'client') s;
$$;

-- Saklama süresi dolan kişinin kayıtları silinirken "yalnız ekleme" kuralı ve
-- denetim kaydı yalnız bu iş için devre dışı kalır. Bayrağı bir kullanıcı kendi
-- oturumunda açsa da işe yaramaz: koşul, çağıranın sistem rolü olmasıdır.
create or replace function internal.purging() returns boolean
language sql stable as $$
  select coalesce(current_setting('imustro.purge', true), '') = 'on'
     and current_user not in ('authenticated', 'anon');
$$;

create or replace function internal.forbid_change() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and internal.purging() then return old; end if;
  raise exception '% tablosu yalnız eklemeye açıktır', tg_table_name using errcode = 'check_violation';
end $$;

create or replace function internal.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
  if internal.purging() then return coalesce(new, old); end if;
  insert into public.audit_log (workspace_id, actor_id, action, table_name, row_id, old_row, new_row)
  values (
    (r ->> 'workspace_id')::uuid,
    (select auth.uid()), lower(tg_op), tg_table_name,
    coalesce(r ->> 'id', r ->> 'user_id', r ->> 'workspace_id'),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

-- Günlük iş: süresi dolan talepleri kapatır, saklama süresi dolanları siler.
create function public.run_privacy_jobs() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  closed integer := 0;
  purged integer := 0;
  failed integer := 0;
begin
  for r in select user_id from public.account_deletions
           where processed_at is null and scheduled_for <= now() loop
    perform internal.close_account(r.user_id);
    closed := closed + 1;
  end loop;
  for r in select user_id, processed_at from public.account_deletions
           where processed_at is not null loop
    if internal.purge_due(r.user_id, r.processed_at) then
      begin
        -- Danışanın program kayıtları ve atamaları (silinmeyi engelleyen bağlar),
        -- ardından profil ve ona bağlı her kayıt zincirle silinir.
        perform set_config('imustro.purge', 'on', true);
        delete from public.assignments where client_id = r.user_id;
        delete from public.enrollments where client_id = r.user_id;
        delete from auth.users where id = r.user_id;
        -- Denetim kaydındaki kopyalar da gider.
        delete from public.audit_log
        where row_id = r.user_id::text
           or old_row ->> 'client_id' = r.user_id::text or new_row ->> 'client_id' = r.user_id::text
           or old_row ->> 'user_id' = r.user_id::text or new_row ->> 'user_id' = r.user_id::text;
        perform set_config('imustro.purge', 'off', true);
        purged := purged + 1;
      exception when foreign_key_violation then
        -- Uzman olarak randevusu kalmış personel hesabı: kapalı kalır, silinmez.
        perform set_config('imustro.purge', 'off', true);
        failed := failed + 1;
      end;
    end if;
  end loop;
  return jsonb_build_object('closed', closed, 'purged', purged, 'kept', failed);
end $$;

-- ---------------------------------------------------------------------
-- 3) Verilerimi indir
-- ---------------------------------------------------------------------
create function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'olusturulma', now(),
    'not', 'Uzmanınızın kendi görüşme notları bu dosyada yer almaz.',
    'hesap', (select jsonb_build_object('e_posta', u.email, 'ad', p.display_name,
                                        'dil', p.locale, 'saat_dilimi', p.timezone,
                                        'kayit', p.created_at)
              from public.profiles p left join auth.users u on u.id = p.id where p.id = me),
    'uyelikler', coalesce((select jsonb_agg(jsonb_build_object(
                    'klinik', w.name, 'rol', m.role, 'katilim', m.joined_at) order by m.joined_at)
                  from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
                  where m.user_id = me), '[]'),
    'telefonlar', coalesce((select jsonb_agg(jsonb_build_object('klinik', w.name, 'telefon', c.phone))
                  from public.client_contacts c join public.workspaces w on w.id = c.workspace_id
                  where c.client_id = me), '[]'),
    'onaylar', coalesce((select jsonb_agg(jsonb_build_object(
                    'klinik', w.name, 'metin', d.title, 'surum', d.version,
                    'onay', c.accepted_at, 'geri_cekme', c.withdrawn_at) order by c.accepted_at)
                  from public.consents c join public.consent_documents d on d.id = c.document_id
                  join public.workspaces w on w.id = c.workspace_id
                  where c.user_id = me), '[]'),
    'randevular', coalesce((select jsonb_agg(jsonb_build_object(
                    'klinik', w.name, 'uzman', e.display_name, 'baslangic', a.starts_at,
                    'sure_dk', a.duration_min, 'durum', a.status, 'tur', a.mode) order by a.starts_at)
                  from public.appointments a join public.workspaces w on w.id = a.workspace_id
                  join public.profiles e on e.id = a.expert_id
                  where a.client_id = me), '[]'),
    'randevu_istekleri', coalesce((select jsonb_agg(jsonb_build_object(
                    'baslangic', q.starts_at, 'durum', q.status, 'olusturma', q.created_at)
                    order by q.created_at)
                  from public.appointment_requests q where q.client_id = me), '[]'),
    'duygu_kartlari', coalesce((select jsonb_agg(jsonb_build_object(
                    'duygu', x.mood, 'not', x.note, 'paylasildi', x.shared, 'tarih', x.created_at)
                    order by x.created_at)
                  from public.mood_entries x where x.client_id = me), '[]'),
    'form_ve_olcek_yanitlari', coalesce((select jsonb_agg(jsonb_build_object(
                    'ad', i.name, 'tarih', r.submitted_at, 'yanitlar', r.answers, 'puanlar', r.scores)
                    order by r.submitted_at)
                  from public.assessment_responses r join public.instruments i on i.id = r.instrument_id
                  where r.client_id = me), '[]'),
    'mesajlar', coalesce((select jsonb_agg(jsonb_build_object(
                    'tarih', g.created_at, 'gonderen', case when g.sender_id = me then 'ben' else 'uzman' end,
                    'metin', g.body) order by g.created_at)
                  from public.messages g where g.client_id = me or g.sender_id = me), '[]')
  );
end $$;

-- ---------------------------------------------------------------------
-- 4) Uzman / yönetici için danışanın gizlilik durumu (yalnız özet)
-- ---------------------------------------------------------------------
create function public.client_privacy(p_workspace_id uuid, p_client_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not internal.is_my_client(p_workspace_id, p_client_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', k, 'title', d.title, 'version', d.version,
        'accepted_at', (select max(c.accepted_at) from public.consents c
                        where c.user_id = p_client_id and c.workspace_id = p_workspace_id
                          and c.document_id = d.id and c.withdrawn_at is null),
        'withdrawn_at', (select max(c.withdrawn_at) from public.consents c
                         where c.user_id = p_client_id and c.workspace_id = p_workspace_id
                           and c.kind = k and c.withdrawn_at is not null))
        order by array_position(array['kvkk', 'informed', 'telehealth']::public.consent_kind[], k))
      from unnest(internal.required_consent_kinds(p_workspace_id)) k
      join public.consent_documents d on d.id = internal.current_consent_doc(p_workspace_id, k)), '[]'),
    'deletion', (select jsonb_build_object('requested_at', a.requested_at,
                                           'scheduled_for', a.scheduled_for,
                                           'processed_at', a.processed_at)
                 from public.account_deletions a where a.user_id = p_client_id),
    'deleted_at', (select deleted_at from public.profiles where id = p_client_id)
  );
end $$;

-- ---------------------------------------------------------------------
-- Yetkiler
-- ---------------------------------------------------------------------
revoke all on function
  internal.current_consent_doc(uuid, public.consent_kind), internal.required_consent_kinds(uuid),
  public.my_pending_consents(uuid), public.accept_consents(uuid, uuid[]),
  public.withdraw_consent(uuid, public.consent_kind), public.my_consents(uuid),
  public.save_consent_document(uuid, public.consent_kind, text, text),
  public.request_account_deletion(), public.cancel_account_deletion(),
  internal.close_account(uuid), internal.purge_due(uuid, timestamptz), public.run_privacy_jobs(),
  public.export_my_data(), public.client_privacy(uuid, uuid)
from public, anon;
grant execute on function
  internal.current_consent_doc(uuid, public.consent_kind), internal.required_consent_kinds(uuid),
  public.my_pending_consents(uuid), public.accept_consents(uuid, uuid[]),
  public.withdraw_consent(uuid, public.consent_kind), public.my_consents(uuid),
  public.save_consent_document(uuid, public.consent_kind, text, text),
  public.request_account_deletion(), public.cancel_account_deletion(),
  public.export_my_data(), public.client_privacy(uuid, uuid)
to authenticated;
-- Kapatma ve silme yalnız zamanlanmış işten (service_role).
grant execute on function internal.purging() to authenticated, service_role;
revoke all on function internal.close_account(uuid), internal.purge_due(uuid, timestamptz),
  public.run_privacy_jobs() from authenticated;
grant execute on function internal.close_account(uuid), internal.purge_due(uuid, timestamptz),
  public.run_privacy_jobs() to service_role;
