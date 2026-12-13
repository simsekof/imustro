-- =====================================================================
-- Imustro v2 · Yapay zekâ ile içe aktarma: kullanım kaydı ve kota
--
-- Klinik bir ölçeğin Word metnini yükler; sunucu fonksiyonu
-- (supabase/functions/instrument-import) metni Claude'a gönderip ölçek
-- TASLAĞI üretir. Burada yalnız maliyet denetimi var:
--   • Her çağrı önce begin_ai_import ile kayıt açar: yetki, aylık kota ve
--     metin boyu sınırı burada, tek işlemde denetlenir.
--   • Bitince finish_ai_import kullanılan jeton sayısını yazar (maliyet raporu).
-- Danışan verisi bu akışa HİÇ girmez: gönderilen yalnız ölçek belgesinin metni.
--
-- Model, aylık kota ve metin sınırı `ai.*` ayarlarıdır. Bunların bedelini
-- platform öder; o yüzden yalnız genel (platform) kapsamda ayarlanırlar,
-- klinik kendi kotasını yükseltemez (aşağıdaki kısıt).
-- Varsayılanlar packages/shared/src/settings/registry.ts ile aynı olmalı
-- (packages/shared/test/settings.test.ts bunu denetler).
-- =====================================================================

alter table public.settings
  add constraint settings_ai_global_only check (key not like 'ai.%' or scope = 'global');

-- Genel (platform) ayarının şu an geçerli değeri; yoksa verilen varsayılan.
create function internal.global_setting(p_key text, p_default jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select value from public.settings
    where key = p_key and workspace_id is null
      and valid_from <= now() and (valid_to is null or valid_to > now())
    order by valid_from desc limit 1
  ), p_default);
$$;

create type public.ai_import_status as enum ('pending', 'succeeded', 'failed');

create table public.ai_imports (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  user_id       uuid references public.profiles (id) on delete set null,
  kind          text not null default 'instrument' check (kind in ('instrument')),
  status        public.ai_import_status not null default 'pending',
  model         text not null,
  input_chars   integer not null check (input_chars > 0),
  input_tokens  integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  error         text check (char_length(error) <= 500),
  created_at    timestamptz not null default now(),
  finished_at   timestamptz
);
-- Kota sorgusu: bir alanın bu ayki kayıtları.
create index ai_imports_ws_month_idx on public.ai_imports (workspace_id, created_at desc);

alter table public.ai_imports enable row level security;
revoke all on public.ai_imports from anon;
-- Yazma yalnız aşağıdaki fonksiyonlarla. Okuma: alan yöneticisi, kaydı açan kişi ve
-- platform (maliyet takibi; içerik ve sağlık verisi yok, yalnız sayılar).
grant select on public.ai_imports to authenticated;
grant all on public.ai_imports to service_role;
create policy own_or_manager_read on public.ai_imports for select to authenticated
  using (user_id = (select auth.uid())
         or workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[]));
create policy platform_read on public.ai_imports for select to authenticated
  using ((select internal.is_platform_admin()));

-- Alanın bu ayki kullanımı ve sınırı (panel "bu ay 3/20" gösterir).
create function public.ai_import_quota(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer;
  v_used  integer;
begin
  if not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Bu çalışma alanında yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  v_limit := (internal.global_setting('ai.import_monthly_limit', '20'))::text::integer;
  select count(*) into v_used from public.ai_imports
  where workspace_id = p_workspace_id and status <> 'failed'
    and created_at >= date_trunc('month', now());
  return jsonb_build_object('limit', v_limit, 'used', v_used);
end $$;

-- Bir içe aktarma başlatır. Başarısız denemeler kotadan düşmez.
create function public.begin_ai_import(p_workspace_id uuid, p_input_chars integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_max   integer;
  v_model text;
  v_used  integer;
  v_id    uuid;
begin
  if (select auth.uid()) is null
     or not internal.has_ws_role(p_workspace_id, internal.staff_roles()) then
    raise exception 'Bu çalışma alanında yetkiniz yok' using errcode = 'insufficient_privilege';
  end if;
  v_limit := (internal.global_setting('ai.import_monthly_limit', '20'))::text::integer;
  v_max   := (internal.global_setting('ai.import_max_chars', '60000'))::text::integer;
  v_model := internal.global_setting('ai.import_model', '"claude-opus-5-5"') #>> '{}';
  if v_model not in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5') then
    v_model := 'claude-opus-5-5';
  end if;

  if v_limit <= 0 then
    raise exception 'Yapay zekâ ile içe aktarma şu an kapalı' using errcode = 'check_violation';
  end if;
  if p_input_chars is null or p_input_chars <= 0 then
    raise exception 'Belge boş' using errcode = 'check_violation';
  end if;
  if p_input_chars > v_max then
    raise exception 'Belge çok uzun (% karakter, sınır %). Yalnız ölçeğin bulunduğu bölümü yükleyin.',
      p_input_chars, v_max using errcode = 'check_violation';
  end if;

  -- Aynı alandan eşzamanlı iki istek kotayı birlikte aşamasın.
  perform pg_advisory_xact_lock(hashtext('ai_import:' || p_workspace_id::text));
  select count(*) into v_used from public.ai_imports
  where workspace_id = p_workspace_id and status <> 'failed'
    and created_at >= date_trunc('month', now());
  if v_used >= v_limit then
    raise exception 'Bu ayın içe aktarma hakkı doldu (%/%)', v_used, v_limit using errcode = 'check_violation';
  end if;

  insert into public.ai_imports (workspace_id, user_id, model, input_chars)
  values (p_workspace_id, (select auth.uid()), v_model, p_input_chars)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'model', v_model, 'remaining', v_limit - v_used - 1);
end $$;

-- Sonucu ve jeton sayılarını yazar. Yalnız kaydı açan kişi, yalnız bir kez.
create function public.finish_ai_import(
  p_id uuid, p_ok boolean, p_input_tokens integer, p_output_tokens integer, p_error text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_imports
  set status = case when p_ok then 'succeeded'::public.ai_import_status else 'failed'::public.ai_import_status end,
      input_tokens = p_input_tokens, output_tokens = p_output_tokens,
      error = left(p_error, 500), finished_at = now()
  where id = p_id and user_id = (select auth.uid()) and status = 'pending';
  if not found then
    raise exception 'İçe aktarma kaydı bulunamadı ya da zaten kapandı' using errcode = 'check_violation';
  end if;
end $$;

revoke all on function public.ai_import_quota(uuid) from public, anon;
revoke all on function public.begin_ai_import(uuid, integer) from public, anon;
revoke all on function public.finish_ai_import(uuid, boolean, integer, integer, text) from public, anon;
grant execute on function public.ai_import_quota(uuid) to authenticated, service_role;
grant execute on function public.begin_ai_import(uuid, integer) to authenticated, service_role;
grant execute on function public.finish_ai_import(uuid, boolean, integer, integer, text) to authenticated, service_role;
grant execute on function internal.global_setting(text, jsonb) to authenticated, service_role;
