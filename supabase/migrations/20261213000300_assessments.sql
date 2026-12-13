-- =====================================================================
-- Imustro v2 · Ölçme araçları (ölçekler, anketler)
--
-- Ölçek → sürüm. Sorular ve puanlama, sürümdeki TEK bir JSON tanımında
-- durur (packages/shared/src/assessments şeması). Yayınlanan sürüm dondurulur;
-- yanıtlar hangi sürümle verildiyse onunla puanlanır, geçmiş hep tutarlıdır.
-- Platformun `library` ölçekleri tüm kliniklere açıktır; klinik kendi
-- ölçeğini kendi çalışma alanında oluşturur.
--
-- Tanım şekli (özet):
--   items:   [{ id, text, type: single_choice|multi_choice|number|text,
--               options?: [{ value: sayı, label }], min?, max?, reverse?, required? }]
--   scoring: { total?: { method: sum|mean, items?: [id] },
--              subscales?: [{ code, name, method, items: [id] }],
--              bands?: [{ scale: total|<code>, min, max, label, level }] }
-- =====================================================================

create table public.instruments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  code         text not null check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name         text not null check (length(name) between 1 and 200),
  description  text not null default '' check (length(description) <= 2000),
  visibility   public.visibility not null default 'private',
  -- Lisanslı ölçekler için kaynak ve izin notu (ör. "Yazardan izin alındı, 2026").
  license_note text not null default '' check (length(license_note) <= 1000),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (workspace_id, code)
);
create trigger instruments_library_owner before insert or update on public.instruments
  for each row execute function internal.assert_library_owner();

create table public.instrument_versions (
  id            uuid primary key default gen_random_uuid(),
  instrument_id uuid not null references public.instruments (id) on delete cascade,
  version       integer not null check (version > 0),
  status        public.publish_state not null default 'draft',
  definition    jsonb not null check (jsonb_typeof(definition) = 'object'),
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (instrument_id, version),
  check ((status = 'draft') = (published_at is null))
);
create index instrument_versions_instrument_idx on public.instrument_versions (instrument_id);
create unique index instrument_versions_one_published
  on public.instrument_versions (instrument_id) where status = 'published';

create function internal.instrument_workspace(p_version uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select i.workspace_id from public.instrument_versions v join public.instruments i on i.id = v.instrument_id
  where v.id = p_version;
$$;

-- ---------------------------------------------------------------------
-- Tanım doğrulama (yayınlarken). Hata mesajı panelde gösterilir.
-- ---------------------------------------------------------------------
create function internal.validate_instrument(d jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_item jsonb;
  v_ids  text[] := '{}';
  v_sub  jsonb;
  v_band jsonb;
  v_codes text[] := array['total'];
  v_ref  text;
begin
  if jsonb_typeof(d -> 'items') is distinct from 'array' or jsonb_array_length(d -> 'items') = 0 then
    raise exception 'Ölçekte en az bir soru olmalı' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(d -> 'items') > 200 then
    raise exception 'Bir ölçekte en fazla 200 soru olabilir' using errcode = 'check_violation';
  end if;
  for v_item in select * from jsonb_array_elements(d -> 'items') loop
    if coalesce(v_item ->> 'id', '') !~ '^[a-z0-9_]{1,32}$' then
      raise exception 'Geçersiz soru kimliği: %', v_item ->> 'id' using errcode = 'check_violation';
    end if;
    if (v_item ->> 'id') = any (v_ids) then
      raise exception 'Aynı soru kimliği iki kez: %', v_item ->> 'id' using errcode = 'check_violation';
    end if;
    v_ids := v_ids || (v_item ->> 'id');
    if coalesce(v_item ->> 'type', '') not in ('single_choice', 'multi_choice', 'number', 'text') then
      raise exception 'Geçersiz soru türü: %', v_item ->> 'type' using errcode = 'check_violation';
    end if;
    if v_item ->> 'type' in ('single_choice', 'multi_choice') and (
         jsonb_typeof(v_item -> 'options') is distinct from 'array'
         or jsonb_array_length(v_item -> 'options') < 2
         or exists (select 1 from jsonb_array_elements(v_item -> 'options') o
                    where jsonb_typeof(o -> 'value') is distinct from 'number')) then
      raise exception 'Seçmeli soruda en az iki seçenek ve sayısal değerler olmalı: %', v_item ->> 'id'
        using errcode = 'check_violation';
    end if;
    if v_item ->> 'type' = 'number' and (
         jsonb_typeof(v_item -> 'min') is distinct from 'number'
         or jsonb_typeof(v_item -> 'max') is distinct from 'number'
         or (v_item ->> 'min')::numeric >= (v_item ->> 'max')::numeric) then
      raise exception 'Sayı sorusunda min < max olmalı: %', v_item ->> 'id' using errcode = 'check_violation';
    end if;
  end loop;

  for v_sub in select * from jsonb_array_elements(coalesce(d #> '{scoring,subscales}', '[]')) loop
    if coalesce(v_sub ->> 'code', '') !~ '^[a-z][a-z0-9_]{0,31}$' or (v_sub ->> 'code') = any (v_codes) then
      raise exception 'Geçersiz ya da tekrarlı alt ölçek kodu: %', v_sub ->> 'code' using errcode = 'check_violation';
    end if;
    v_codes := v_codes || (v_sub ->> 'code');
    for v_ref in select jsonb_array_elements_text(coalesce(v_sub -> 'items', '[]')) loop
      if not v_ref = any (v_ids) then
        raise exception 'Alt ölçek % olmayan soruya bağlı: %', v_sub ->> 'code', v_ref using errcode = 'check_violation';
      end if;
    end loop;
  end loop;
  for v_ref in select jsonb_array_elements_text(coalesce(d #> '{scoring,total,items}', '[]')) loop
    if not v_ref = any (v_ids) then
      raise exception 'Toplam puan olmayan soruya bağlı: %', v_ref using errcode = 'check_violation';
    end if;
  end loop;
  for v_band in select * from jsonb_array_elements(coalesce(d #> '{scoring,bands}', '[]')) loop
    if not coalesce(v_band ->> 'scale', 'total') = any (v_codes)
       or jsonb_typeof(v_band -> 'min') is distinct from 'number'
       or jsonb_typeof(v_band -> 'max') is distinct from 'number'
       or (v_band ->> 'min')::numeric > (v_band ->> 'max')::numeric then
      raise exception 'Geçersiz puan aralığı: %', v_band using errcode = 'check_violation';
    end if;
  end loop;
end $$;

-- Yayınlanmış ölçek sürümü değişmez; yayınlarken tanım doğrulanır.
create function internal.guard_instrument_version() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and exists (select 1 from public.instruments where id = old.instrument_id) then
      raise exception 'Yayınlanmış ölçek sürümü silinemez' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Yeni sürüm taslak olarak açılır' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.instrument_id <> old.instrument_id or new.version <> old.version then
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
    perform internal.validate_instrument(new.definition);
    new.published_at := now();
  end if;
  return new;
end $$;
create trigger instrument_versions_guard before insert or update or delete on public.instrument_versions
  for each row execute function internal.guard_instrument_version();

-- ---------------------------------------------------------------------
-- Puanlama. packages/shared/src/assessments/score.ts ile AYNI algoritma;
-- testler iki tarafı aynı örneklerle sınar.
--  * Seçmeli: seçilen seçeneğin değeri; ters puanlıysa (min + max) - değer.
--  * Çoklu seçim: seçilenlerin toplamı.  * Sayı: min..max içinde olmalı.
--  * Metin: puanlanmaz.  * Toplam: belirtilmezse puanlanan tüm sorular.
--  * Ortalama: yalnız yanıtlanan sorular üzerinden; sonuç 2 haneye yuvarlanır.
-- ---------------------------------------------------------------------
create function internal.score_response(d jsonb, answers jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_item  jsonb;
  v_id    text;
  v_ans   jsonb;
  v_val   numeric;
  v_lo    numeric;
  v_hi    numeric;
  v_vals  jsonb := '{}';            -- soru id → puan
  v_scored text[] := '{}';          -- puanlanabilir sorular
  v_answered integer := 0;
  v_scales jsonb := '{}';
  v_bands  jsonb := '{}';
  v_sub   jsonb;
  v_band  jsonb;
  v_items text[];
  v_method text;
  v_sum   numeric;
  v_n     integer;
  v_score numeric;
begin
  if jsonb_typeof(answers) is distinct from 'object' then
    raise exception 'Yanıtlar bir nesne olmalı' using errcode = 'check_violation';
  end if;
  for v_item in select * from jsonb_array_elements(d -> 'items') loop
    v_id := v_item ->> 'id';
    v_ans := answers -> v_id;
    if v_item ->> 'type' <> 'text' then v_scored := v_scored || v_id; end if;
    if v_ans is null or v_ans = 'null'::jsonb then
      if coalesce((v_item ->> 'required')::boolean, true) then
        raise exception 'Zorunlu soru yanıtlanmadı: %', v_id using errcode = 'check_violation';
      end if;
      continue;
    end if;
    v_answered := v_answered + 1;
    case v_item ->> 'type'
      when 'single_choice' then
        if jsonb_typeof(v_ans) <> 'number' then
          raise exception 'Geçersiz seçenek: %', v_id using errcode = 'check_violation';
        end if;
        v_val := v_ans::text::numeric;
        if not exists (select 1 from jsonb_array_elements(v_item -> 'options') o where (o ->> 'value')::numeric = v_val) then
          raise exception 'Geçersiz seçenek: %', v_id using errcode = 'check_violation';
        end if;
        if coalesce((v_item ->> 'reverse')::boolean, false) then
          select min((o ->> 'value')::numeric), max((o ->> 'value')::numeric) into v_lo, v_hi
          from jsonb_array_elements(v_item -> 'options') o;
          v_val := v_lo + v_hi - v_val;
        end if;
      when 'multi_choice' then
        if jsonb_typeof(v_ans) <> 'array'
           or exists (select 1 from jsonb_array_elements(v_ans) a where jsonb_typeof(a) <> 'number') then
          raise exception 'Geçersiz seçenekler: %', v_id using errcode = 'check_violation';
        end if;
        if exists (select 1 from jsonb_array_elements(v_ans) a
                   where not exists (select 1 from jsonb_array_elements(v_item -> 'options') o
                                     where (o ->> 'value')::numeric = a::text::numeric)) then
          raise exception 'Geçersiz seçenekler: %', v_id using errcode = 'check_violation';
        end if;
        select coalesce(sum(a::text::numeric), 0) into v_val from jsonb_array_elements(v_ans) a;
      when 'number' then
        if jsonb_typeof(v_ans) <> 'number' then
          raise exception 'Sayı bekleniyordu: %', v_id using errcode = 'check_violation';
        end if;
        v_val := v_ans::text::numeric;
        if v_val < (v_item ->> 'min')::numeric or v_val > (v_item ->> 'max')::numeric then
          raise exception 'Sayı aralık dışında: %', v_id using errcode = 'check_violation';
        end if;
      else
        if jsonb_typeof(v_ans) <> 'string' or length(v_ans #>> '{}') > 4000 then
          raise exception 'Geçersiz metin yanıtı: %', v_id using errcode = 'check_violation';
        end if;
        continue;
    end case;
    v_vals := v_vals || jsonb_build_object(v_id, v_val);
  end loop;

  -- Toplam + alt ölçekler aynı yoldan hesaplanır.
  for v_sub in
    select jsonb_build_object('code', 'total', 'method', coalesce(d #>> '{scoring,total,method}', 'sum'),
                              'items', d #> '{scoring,total,items}')
    union all
    select s from jsonb_array_elements(coalesce(d #> '{scoring,subscales}', '[]')) s
  loop
    if v_sub -> 'items' is null or v_sub -> 'items' = 'null'::jsonb then
      v_items := v_scored;
    else
      select coalesce(array_agg(x), '{}') into v_items from jsonb_array_elements_text(v_sub -> 'items') x;
    end if;
    v_method := coalesce(v_sub ->> 'method', 'sum');
    select coalesce(sum((v_vals ->> k)::numeric), 0), count(v_vals -> k) into v_sum, v_n
    from unnest(v_items) k where v_vals ? k;
    v_score := case
      when v_method = 'mean' then case when v_n = 0 then null else round(v_sum / v_n, 2) end
      else v_sum end;
    v_scales := v_scales || jsonb_build_object(v_sub ->> 'code', v_score);
  end loop;

  for v_band in select * from jsonb_array_elements(coalesce(d #> '{scoring,bands}', '[]')) loop
    v_score := (v_scales ->> coalesce(v_band ->> 'scale', 'total'))::numeric;
    if v_score is not null and v_score >= (v_band ->> 'min')::numeric and v_score <= (v_band ->> 'max')::numeric
       and not v_bands ? coalesce(v_band ->> 'scale', 'total') then
      v_bands := v_bands || jsonb_build_object(coalesce(v_band ->> 'scale', 'total'),
                   jsonb_build_object('label', v_band ->> 'label', 'level', coalesce((v_band ->> 'level')::int, 0)));
    end if;
  end loop;

  return jsonb_build_object(
    'total', v_scales -> 'total',
    'subscales', v_scales - 'total',
    'bands', v_bands,
    'answered', v_answered);
end $$;
