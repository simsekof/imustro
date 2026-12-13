-- =====================================================================
-- Imustro v2 · Ölçme araçları: ölçek tanımı, sürüm, atama, yanıt, puan
--
--  * Ölçek (assessments): boş workspace_id = Imustro ortak kütüphanesi
--    (tüm klinikler seçip atayabilir); dolu = kliniğin kendi ölçeği.
--  * Sürüm (assessment_versions): sorular ve puanlama tek bir JSON tanımda
--    (definition). Yayınlanan sürüm dondurulur; eski yanıtlar hep aynı
--    sorulara ve puanlamaya bağlı kalır (gelişim grafiği bozulmaz).
--  * Atama: uzman bir danışana ölçek atar; istenirse belirli aralıkla
--    tekrarlanır (ör. 14 günde bir), her uygulama ayrı bir atamadır.
--  * Yanıt: danışan yalnız submit_assessment fonksiyonuyla gönderir.
--    Puan VERİTABANINDA hesaplanır; istemcinin gönderdiği puana güvenilmez.
--    Yanıtlar değiştirilemez ve silinemez (klinik kayıt).
--
-- Tanım biçimi (packages/shared/src/assessments ile aynı):
--   { "instructions": "...",
--     "items":  [{ "id": "q1", "type": "choice", "text": "...",
--                  "options": [{ "value": 0, "label": "Hiç" }, ...],
--                  "reverse": false, "required": true },
--                { "id": "q2", "type": "number", "text": "...", "min": 0, "max": 10 },
--                { "id": "not", "type": "text", "text": "...", "required": false }],
--     "scales": [{ "code": "toplam", "label": "Toplam", "method": "sum",
--                  "items": ["q1", "q2"],
--                  "bands": [{ "min": 0, "max": 4, "label": "Düşük" },
--                            { "min": 5, "max": 20, "label": "Yüksek", "flag": true }] }] }
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tanım doğrulama (yazarken) ve yanıt doğrulama (gönderirken)
-- ---------------------------------------------------------------------
create function internal.validate_assessment_definition(d jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  it jsonb; opt jsonb; sc jsonb; b jsonb; ref text;
  ids text[] := '{}'; scored text[] := '{}'; codes text[] := '{}';
  prev_max numeric;
begin
  if jsonb_typeof(d) is distinct from 'object' then
    raise exception 'Ölçek tanımı bir nesne olmalı' using errcode = 'check_violation';
  end if;
  if octet_length(d::text) > 262144 then
    raise exception 'Ölçek tanımı çok büyük' using errcode = 'check_violation';
  end if;
  if length(coalesce(d->>'instructions', '')) > 4000 then
    raise exception 'Yönerge çok uzun' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(d->'items') is distinct from 'array' or jsonb_array_length(d->'items') not between 1 and 200 then
    raise exception 'Ölçekte 1-200 soru olmalı' using errcode = 'check_violation';
  end if;

  for it in select x from jsonb_array_elements(d->'items') x loop
    if jsonb_typeof(it) is distinct from 'object' or coalesce(it->>'id', '') !~ '^[a-z][a-z0-9_]{0,31}$' then
      raise exception 'Geçersiz soru kimliği: %', it->>'id' using errcode = 'check_violation';
    end if;
    if (it->>'id') = any(ids) then
      raise exception 'Soru kimliği tekrar ediyor: %', it->>'id' using errcode = 'check_violation';
    end if;
    ids := ids || (it->>'id');
    if length(coalesce(it->>'text', '')) not between 1 and 2000 then
      raise exception 'Soru metni 1-2000 karakter olmalı (%)', it->>'id' using errcode = 'check_violation';
    end if;
    if it ? 'required' and jsonb_typeof(it->'required') <> 'boolean' then
      raise exception 'required doğru/yanlış olmalı (%)', it->>'id' using errcode = 'check_violation';
    end if;
    if it ? 'reverse' and (jsonb_typeof(it->'reverse') <> 'boolean'
                           or (it->>'type' is distinct from 'choice' and (it->>'reverse')::boolean)) then
      raise exception 'Ters puanlama yalnız seçmeli sorularda olur (%)', it->>'id' using errcode = 'check_violation';
    end if;
    case it->>'type'
      when 'choice' then
        if jsonb_typeof(it->'options') is distinct from 'array' or jsonb_array_length(it->'options') not between 2 and 20 then
          raise exception 'Seçmeli soruda 2-20 seçenek olmalı (%)', it->>'id' using errcode = 'check_violation';
        end if;
        for opt in select x from jsonb_array_elements(it->'options') x loop
          if jsonb_typeof(opt->'value') is distinct from 'number'
             or length(coalesce(opt->>'label', '')) not between 1 and 300 then
            raise exception 'Seçeneğin sayısal değeri ve etiketi olmalı (%)', it->>'id' using errcode = 'check_violation';
          end if;
        end loop;
        if (select count(distinct (x->>'value')::numeric) from jsonb_array_elements(it->'options') x)
           <> jsonb_array_length(it->'options') then
          raise exception 'Seçenek değerleri tekrar ediyor (%)', it->>'id' using errcode = 'check_violation';
        end if;
        scored := scored || (it->>'id');
      when 'number' then
        if jsonb_typeof(it->'min') is distinct from 'number' or jsonb_typeof(it->'max') is distinct from 'number'
           or (it->>'min')::numeric >= (it->>'max')::numeric then
          raise exception 'Sayısal soruda en az < en çok olmalı (%)', it->>'id' using errcode = 'check_violation';
        end if;
        scored := scored || (it->>'id');
      when 'text' then
        null;
      else
        raise exception 'Bilinmeyen soru türü: %', it->>'type' using errcode = 'check_violation';
    end case;
  end loop;

  if d ? 'scales' then
    if jsonb_typeof(d->'scales') <> 'array' or jsonb_array_length(d->'scales') > 20 then
      raise exception 'En fazla 20 alt ölçek olur' using errcode = 'check_violation';
    end if;
    for sc in select x from jsonb_array_elements(d->'scales') x loop
      if coalesce(sc->>'code', '') !~ '^[a-z][a-z0-9_]{0,31}$' or (sc->>'code') = any(codes) then
        raise exception 'Geçersiz ya da tekrar eden alt ölçek kodu: %', sc->>'code' using errcode = 'check_violation';
      end if;
      codes := codes || (sc->>'code');
      if length(coalesce(sc->>'label', '')) not between 1 and 200 then
        raise exception 'Alt ölçek adı gerekli (%)', sc->>'code' using errcode = 'check_violation';
      end if;
      if coalesce(sc->>'method', '') not in ('sum', 'mean') then
        raise exception 'Puanlama yöntemi sum ya da mean olmalı (%)', sc->>'code' using errcode = 'check_violation';
      end if;
      if jsonb_typeof(sc->'items') is distinct from 'array' or jsonb_array_length(sc->'items') not between 1 and 200 then
        raise exception 'Alt ölçekte en az bir soru olmalı (%)', sc->>'code' using errcode = 'check_violation';
      end if;
      for ref in select jsonb_array_elements_text(sc->'items') loop
        if not ref = any(scored) then
          raise exception 'Alt ölçek % puanlanabilir olmayan soruya bağlı: %', sc->>'code', ref using errcode = 'check_violation';
        end if;
      end loop;
      if sc ? 'bands' then
        if jsonb_typeof(sc->'bands') <> 'array' or jsonb_array_length(sc->'bands') > 10 then
          raise exception 'En fazla 10 puan aralığı olur (%)', sc->>'code' using errcode = 'check_violation';
        end if;
        prev_max := null;
        for b in select x from jsonb_array_elements(sc->'bands') x loop
          if jsonb_typeof(b->'min') is distinct from 'number' or jsonb_typeof(b->'max') is distinct from 'number'
             or (b->>'min')::numeric > (b->>'max')::numeric
             or length(coalesce(b->>'label', '')) not between 1 and 100
             or (b ? 'flag' and jsonb_typeof(b->'flag') <> 'boolean') then
            raise exception 'Geçersiz puan aralığı (%)', sc->>'code' using errcode = 'check_violation';
          end if;
          if prev_max is not null and (b->>'min')::numeric <= prev_max then
            raise exception 'Puan aralıkları artan sırada ve çakışmasız olmalı (%)', sc->>'code' using errcode = 'check_violation';
          end if;
          prev_max := (b->>'max')::numeric;
        end loop;
      end if;
    end loop;
  end if;
end $$;

create function internal.validate_answers(d jsonb, a jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  it jsonb; v jsonb; k text;
begin
  if jsonb_typeof(a) is distinct from 'object' then
    raise exception 'Yanıtlar bir nesne olmalı' using errcode = 'check_violation';
  end if;
  if octet_length(a::text) > 65536 then
    raise exception 'Yanıtlar çok büyük' using errcode = 'check_violation';
  end if;
  for k in select jsonb_object_keys(a) loop
    if not exists (select 1 from jsonb_array_elements(d->'items') x where x->>'id' = k) then
      raise exception 'Ölçekte olmayan soru: %', k using errcode = 'check_violation';
    end if;
  end loop;
  for it in select x from jsonb_array_elements(d->'items') x loop
    v := a->(it->>'id');
    if v is null or jsonb_typeof(v) = 'null' then
      -- Seçmeli ve sayısal sorular varsayılan zorunlu; açık uçlu sorular değil.
      if coalesce((it->>'required')::boolean, it->>'type' <> 'text') then
        raise exception 'Yanıtlanmamış soru: %', it->>'id' using errcode = 'check_violation';
      end if;
      continue;
    end if;
    case it->>'type'
      when 'choice' then
        if jsonb_typeof(v) <> 'number' or not exists (
          select 1 from jsonb_array_elements(it->'options') o where (o->>'value')::numeric = (v#>>'{}')::numeric) then
          raise exception 'Geçersiz seçenek: %', it->>'id' using errcode = 'check_violation';
        end if;
      when 'number' then
        if jsonb_typeof(v) <> 'number'
           or (v#>>'{}')::numeric not between (it->>'min')::numeric and (it->>'max')::numeric then
          raise exception 'Sayı aralık dışında: %', it->>'id' using errcode = 'check_violation';
        end if;
      when 'text' then
        if jsonb_typeof(v) <> 'string' or length(v#>>'{}') > 4000 then
          raise exception 'Metin yanıt geçersiz: %', it->>'id' using errcode = 'check_violation';
        end if;
    end case;
  end loop;
end $$;

-- Puanlama: her alt ölçek için toplam ya da ortalama, ters maddeler çevrilir,
-- puan aralığı (band) ve uyarı işareti (flag) eklenir. Yanıtlanmamış (isteğe bağlı)
-- sorular hesaba girmez; kaç sorunun yanıtlandığı "answered" alanında durur.
create function internal.score_assessment(d jsonb, a jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  sc jsonb; it jsonb; band jsonb;
  result jsonb := '{}';
  v numeric; total numeric; n integer; score numeric; lo numeric; hi numeric;
begin
  for sc in select x from jsonb_array_elements(coalesce(d->'scales', '[]')) x loop
    total := 0; n := 0;
    for it in select x from jsonb_array_elements(d->'items') x
              where x->>'id' in (select jsonb_array_elements_text(sc->'items')) loop
      if jsonb_typeof(a->(it->>'id')) = 'number' then
        v := (a->>(it->>'id'))::numeric;
        if it->>'type' = 'choice' and coalesce((it->>'reverse')::boolean, false) then
          select min((o->>'value')::numeric), max((o->>'value')::numeric) into lo, hi
          from jsonb_array_elements(it->'options') o;
          v := lo + hi - v;
        end if;
        total := total + v;
        n := n + 1;
      end if;
    end loop;
    score := case when n = 0 then null
                  when sc->>'method' = 'mean' then round(total / n, 2)
                  else total end;
    band := null;
    if score is not null then
      select x into band from jsonb_array_elements(coalesce(sc->'bands', '[]')) x
      where score between (x->>'min')::numeric and (x->>'max')::numeric
      limit 1;
    end if;
    result := result || jsonb_build_object(sc->>'code', jsonb_build_object(
      'score', score, 'answered', n, 'band', band->>'label',
      'flag', coalesce((band->>'flag')::boolean, false)));
  end loop;
  return result;
end $$;
-- Panel önizlemesi ve testler aynı fonksiyonu kullanabilsin: yalnız hesap, veri okumaz.
grant execute on function internal.score_assessment(jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Tablolar
-- ---------------------------------------------------------------------
create table public.assessments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete restrict,
  code         text not null check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name         text not null check (length(name) between 1 and 200),
  description  text not null default '' check (length(description) <= 4000),
  -- Kaynak ve lisans notu (ör. "kamu malı", "yazarından izinli"). Klinikler görür.
  source_note  text not null default '' check (length(source_note) <= 1000),
  -- Lisanslı/standart ölçeklerde değiştirilmiş kopya norm geçerliliğini bozar: kopyalama kapatılabilir.
  copyable     boolean not null default true,
  created_at   timestamptz not null default now(),
  constraint assessments_ws_code_key unique nulls not distinct (workspace_id, code)
);
create index assessments_ws_idx on public.assessments (workspace_id) where workspace_id is not null;

create table public.assessment_versions (
  id            uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments (id) on delete restrict,
  version       integer not null check (version > 0),
  status        public.publish_state not null default 'draft',
  published_at  timestamptz,
  definition    jsonb not null,
  created_at    timestamptz not null default now(),
  unique (assessment_id, version),
  check ((status = 'draft') = (published_at is null))
);
create unique index assessment_versions_one_published
  on public.assessment_versions (assessment_id) where status = 'published';

create table public.assessment_assignments (
  id                       uuid primary key default gen_random_uuid(),
  workspace_id             uuid not null references public.workspaces (id) on delete restrict,
  client_id                uuid not null references public.profiles (id) on delete restrict,
  assessment_version_id    uuid not null references public.assessment_versions (id) on delete restrict,
  enrollment_id            uuid references public.enrollments (id) on delete restrict,
  assigned_by              uuid default auth.uid() references public.profiles (id) on delete set null,
  status                   public.assessment_assignment_status not null default 'pending',
  available_from           timestamptz not null default now(),
  due_at                   timestamptz,
  -- Tekrarlı ölçüm: tamamlanınca aynı seride bir sonraki uygulama açılır.
  repeat_every_days        integer check (repeat_every_days between 1 and 365),
  repeat_until             timestamptz,
  series_id                uuid not null default gen_random_uuid(),
  -- Puanı danışana gösterme kararı uzmanındır (varsayılanı ayardan gelir).
  share_results_with_client boolean not null default false,
  completed_at             timestamptz,
  created_at               timestamptz not null default now(),
  check (repeat_until is null or repeat_every_days is not null),
  check (due_at is null or due_at >= available_from),
  check ((status = 'completed') = (completed_at is not null))
);
create index assessment_assignments_client_idx on public.assessment_assignments (client_id, status);
create index assessment_assignments_ws_idx on public.assessment_assignments (workspace_id, status);
create index assessment_assignments_series_idx on public.assessment_assignments (series_id);

create table public.assessment_responses (
  id                    uuid primary key default gen_random_uuid(),
  assignment_id         uuid not null unique references public.assessment_assignments (id) on delete restrict,
  -- Aşağıdakiler atamadan kopyalanır: RLS ve gelişim sorguları tek tabloda kalır (ucuz).
  workspace_id          uuid not null references public.workspaces (id) on delete restrict,
  client_id             uuid not null references public.profiles (id) on delete restrict,
  assessment_version_id uuid not null references public.assessment_versions (id) on delete restrict,
  answers               jsonb not null,
  scores                jsonb not null,
  submitted_at          timestamptz not null default now()
);
create index assessment_responses_client_idx on public.assessment_responses (client_id, submitted_at);
create index assessment_responses_ws_idx on public.assessment_responses (workspace_id, submitted_at);
create trigger assessment_responses_append_only before update or delete on public.assessment_responses
  for each row execute function internal.forbid_change();

-- ---------------------------------------------------------------------
-- Tutarlılık tetikleyicileri
-- ---------------------------------------------------------------------
create function internal.check_assessment_version() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Yayınlanmış ölçek sürümü silinemez' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.assessment_id <> old.assessment_id or new.version <> old.version then
      raise exception 'Sürüm kimliği değiştirilemez' using errcode = 'check_violation';
    end if;
    if old.status <> 'draft' and new.definition is distinct from old.definition then
      raise exception 'Yayınlanmış ölçek değiştirilemez; yeni sürüm açın' using errcode = 'check_violation';
    end if;
    if old.status = 'published' and new.status = 'draft'
       or old.status = 'archived' and new.status <> 'archived' then
      raise exception 'Sürüm durumu geri alınamaz (% → %)', old.status, new.status using errcode = 'check_violation';
    end if;
    if old.status = 'draft' and new.status = 'published' then
      new.published_at := now();
    end if;
  end if;
  perform internal.validate_assessment_definition(new.definition);
  return new;
end $$;
create trigger assessment_versions_check before insert or update or delete on public.assessment_versions
  for each row execute function internal.check_assessment_version();

create function internal.check_assessment_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_status public.publish_state;
begin
  if tg_op = 'UPDATE' then
    if (new.workspace_id, new.client_id, new.assessment_version_id, new.series_id, new.enrollment_id, new.assigned_by)
       is distinct from
       (old.workspace_id, old.client_id, old.assessment_version_id, old.series_id, old.enrollment_id, old.assigned_by) then
      raise exception 'Atamanın kişisi, ölçeği ve serisi değiştirilemez' using errcode = 'check_violation';
    end if;
    if old.status <> 'pending'
       and (to_jsonb(new) - 'share_results_with_client') is distinct from (to_jsonb(old) - 'share_results_with_client') then
      raise exception 'Tamamlanmış/iptal edilmiş atama değiştirilemez' using errcode = 'check_violation';
    end if;
    if new.status = 'completed' and old.status <> 'completed'
       and not exists (select 1 from public.assessment_responses where assignment_id = new.id) then
      raise exception 'Atama yalnız yanıt gönderilerek tamamlanır' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  select a.workspace_id, v.status into v_ws, v_status
  from public.assessment_versions v join public.assessments a on a.id = v.assessment_id
  where v.id = new.assessment_version_id;
  if v_status is distinct from 'published' then
    raise exception 'Yalnız yayındaki ölçek sürümü atanabilir' using errcode = 'check_violation';
  end if;
  if v_ws is not null and v_ws <> new.workspace_id then
    raise exception 'Ölçek başka bir çalışma alanına ait' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.workspace_members
                 where workspace_id = new.workspace_id and user_id = new.client_id
                   and role = 'client' and status = 'active') then
    raise exception 'Danışan bu çalışma alanının üyesi değil' using errcode = 'check_violation';
  end if;
  if new.enrollment_id is not null and not exists (
    select 1 from public.enrollments
    where id = new.enrollment_id and workspace_id = new.workspace_id and client_id = new.client_id) then
    raise exception 'Program kaydı bu danışana/çalışma alanına ait değil' using errcode = 'check_violation';
  end if;
  if new.status <> 'pending' then
    raise exception 'Yeni atama beklemede başlar' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger assessment_assignments_check before insert or update on public.assessment_assignments
  for each row execute function internal.check_assessment_assignment();

-- ---------------------------------------------------------------------
-- Yetki yardımcıları
-- ---------------------------------------------------------------------
create function internal.can_author_assessment(p_assessment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assessments a
    where a.id = p_assessment
      and case when a.workspace_id is null then internal.is_admin()
               else internal.ws_manager(a.workspace_id) end
  )
$$;

create function internal.assessment_version_readable(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assessment_versions v join public.assessments a on a.id = v.assessment_id
    where v.id = p_version and (
      (v.status <> 'draft' and (a.workspace_id is null or internal.ws_member(a.workspace_id)))
      or internal.can_author_assessment(a.id)
      or internal.is_admin()
    )
  )
$$;

do $$
declare f text;
begin
  foreach f in array array['can_author_assessment(uuid)', 'assessment_version_readable(uuid)'] loop
    execute format('revoke all on function internal.%s from public, anon', f);
    execute format('grant execute on function internal.%s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Uygulama fonksiyonları
-- ---------------------------------------------------------------------

-- Danışan ölçeği doldurur. Puan burada hesaplanır; tekrarlı ölçümde sonraki uygulama açılır.
create function public.submit_assessment(p_assignment uuid, p_answers jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_as public.assessment_assignments;
  v_def jsonb;
  v_scores jsonb;
  v_resp uuid;
  v_next timestamptz;
begin
  select * into v_as from public.assessment_assignments where id = p_assignment for update;
  if not found or v_as.client_id is distinct from (select auth.uid()) then
    raise exception 'Atama bulunamadı' using errcode = 'insufficient_privilege';
  end if;
  if v_as.status <> 'pending' then
    raise exception 'Bu ölçek zaten tamamlanmış ya da iptal edilmiş' using errcode = 'check_violation';
  end if;
  if v_as.available_from > now() then
    raise exception 'Bu ölçek henüz açılmadı' using errcode = 'check_violation';
  end if;

  select definition into v_def from public.assessment_versions where id = v_as.assessment_version_id;
  perform internal.validate_answers(v_def, p_answers);
  v_scores := internal.score_assessment(v_def, p_answers);

  insert into public.assessment_responses (assignment_id, workspace_id, client_id, assessment_version_id, answers, scores)
  values (v_as.id, v_as.workspace_id, v_as.client_id, v_as.assessment_version_id, p_answers, v_scores)
  returning id into v_resp;

  update public.assessment_assignments set status = 'completed', completed_at = now() where id = v_as.id;

  -- Programa bağlıysa yolculuk günlüğüne yazılır. Puan YAZILMAZ: günlüğü danışan da okur.
  if v_as.enrollment_id is not null then
    insert into public.journey_events (enrollment_id, type, payload, actor_id)
    values (v_as.enrollment_id, 'assessment.completed', jsonb_build_object('assignmentId', v_as.id), v_as.client_id);
  end if;

  if v_as.repeat_every_days is not null then
    v_next := v_as.available_from + make_interval(days => v_as.repeat_every_days);
    -- Geç doldurulduysa bir sonraki uygulama bugünden önce açılmaz.
    if v_next < now() then v_next := now(); end if;
    if v_as.repeat_until is null or v_next <= v_as.repeat_until then
      insert into public.assessment_assignments (
        workspace_id, client_id, assessment_version_id, enrollment_id, assigned_by,
        available_from, due_at, repeat_every_days, repeat_until, series_id, share_results_with_client)
      values (
        v_as.workspace_id, v_as.client_id, v_as.assessment_version_id, v_as.enrollment_id, v_as.assigned_by,
        v_next, v_next + (v_as.due_at - v_as.available_from), v_as.repeat_every_days, v_as.repeat_until,
        v_as.series_id, v_as.share_results_with_client);
    end if;
  end if;
  return v_resp;
end $$;
revoke all on function public.submit_assessment(uuid, jsonb) from public, anon;
grant execute on function public.submit_assessment(uuid, jsonb) to authenticated, service_role;

-- Kütüphaneden kliniğe düzenlenebilir kopya (kopyalanabilir işaretliyse). Döner: yeni taslak sürüm.
create function public.copy_assessment_to_workspace(source_version_id uuid, target_workspace_id uuid, new_code text, new_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src record;
  v_new_assessment uuid;
  v_new uuid;
begin
  if (select auth.uid()) is not null and not internal.ws_manager(target_workspace_id) then
    raise exception 'Yetkisiz' using errcode = 'insufficient_privilege';
  end if;
  select v.definition, a.copyable, a.description, a.source_note into v_src
  from public.assessment_versions v join public.assessments a on a.id = v.assessment_id
  where v.id = source_version_id;
  if not found or ((select auth.uid()) is not null and not internal.assessment_version_readable(source_version_id)) then
    raise exception 'Ölçek bulunamadı' using errcode = 'insufficient_privilege';
  end if;
  if not v_src.copyable then
    raise exception 'Bu ölçek lisansı gereği kopyalanamaz; olduğu gibi atanabilir' using errcode = 'check_violation';
  end if;
  insert into public.assessments (workspace_id, code, name, description, source_note)
  values (target_workspace_id, new_code, new_name, v_src.description, v_src.source_note)
  returning id into v_new_assessment;
  insert into public.assessment_versions (assessment_id, version, definition)
  values (v_new_assessment, 1, v_src.definition) returning id into v_new;
  return v_new;
end $$;
revoke all on function public.copy_assessment_to_workspace(uuid, uuid, text, text) from public, anon;
grant execute on function public.copy_assessment_to_workspace(uuid, uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Gelişim: her yanıtın alt ölçek puanları, satır satır (grafik için).
-- security_invoker: görünüm, sorgulayanın RLS yetkileriyle çalışır.
-- ---------------------------------------------------------------------
create view public.assessment_scale_scores with (security_invoker = true) as
select
  r.id            as response_id,
  r.workspace_id,
  r.client_id,
  v.assessment_id,
  r.assessment_version_id,
  asg.series_id,
  s.key           as scale_code,
  (s.value->>'score')::numeric as score,
  (s.value->>'answered')::integer as answered,
  s.value->>'band' as band,
  coalesce((s.value->>'flag')::boolean, false) as flag,
  r.submitted_at
from public.assessment_responses r
join public.assessment_versions v on v.id = r.assessment_version_id
join public.assessment_assignments asg on asg.id = r.assignment_id
cross join lateral jsonb_each(r.scores) s;

-- ---------------------------------------------------------------------
-- RLS ve yetkiler
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['assessments', 'assessment_versions', 'assessment_assignments', 'assessment_responses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
  -- Yanıtlar denetim kaydına KOPYALANMAZ (sağlık verisi tek yerde durur); zaten değiştirilemez.
  foreach t in array array['assessments', 'assessment_versions', 'assessment_assignments'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s
                      for each row execute function internal.audit()', t);
  end loop;
end $$;
grant select on public.assessment_scale_scores to authenticated, service_role;
revoke all on public.assessment_scale_scores from anon;

-- Ölçekler: kütüphane herkese, kliniğin ölçeği üyelerine; yazma: kütüphanede platform, klinikte yönetici.
create policy visible_read on public.assessments for select to authenticated
  using (workspace_id is null or internal.ws_member(workspace_id) or internal.is_admin());
create policy author_write on public.assessments for all to authenticated
  using (case when workspace_id is null then internal.is_admin() else internal.ws_manager(workspace_id) end)
  with check (case when workspace_id is null then internal.is_admin() else internal.ws_manager(workspace_id) end);

create policy visible_read on public.assessment_versions for select to authenticated
  using (internal.assessment_version_readable(id));
create policy author_write on public.assessment_versions for all to authenticated
  using (internal.can_author_assessment(assessment_id))
  with check (internal.can_author_assessment(assessment_id));

-- Atama: danışan kendi atamasını görür; uzman/yönetici bakımını üstlendiği danışana atar ve yönetir.
-- Platform yöneticisinin genel okuma yetkisi YOK (klinik veri).
create policy participant_read on public.assessment_assignments for select to authenticated
  using (client_id = (select auth.uid()) or internal.can_care_for(workspace_id, client_id));
create policy carer_insert on public.assessment_assignments for insert to authenticated
  with check (internal.can_care_for(workspace_id, client_id));
create policy carer_update on public.assessment_assignments for update to authenticated
  using (internal.can_care_for(workspace_id, client_id))
  with check (internal.can_care_for(workspace_id, client_id));
create policy carer_delete on public.assessment_assignments for delete to authenticated
  using (internal.can_care_for(workspace_id, client_id) and status = 'pending');

-- Yanıt: yalnız submit_assessment yazar. Danışan, uzman paylaştıysa kendi sonucunu görür.
create policy carer_read on public.assessment_responses for select to authenticated
  using (internal.can_care_for(workspace_id, client_id));
create policy client_shared_read on public.assessment_responses for select to authenticated
  using (client_id = (select auth.uid()) and exists (
    select 1 from public.assessment_assignments a
    where a.id = assignment_id and a.share_results_with_client));
