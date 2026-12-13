-- =====================================================================
-- Imustro v2 · Yapay zekâ ile içe aktarma: egzersiz / ödev formu türü
-- Aynı aylık hak ölçek ve form içe aktarmalarında ortaktır.
-- =====================================================================

alter table public.ai_imports drop constraint ai_imports_kind_check;
alter table public.ai_imports add constraint ai_imports_kind_check check (kind in ('instrument', 'exercise'));

drop function public.begin_ai_import(uuid, integer);
create function public.begin_ai_import(
  p_workspace_id uuid, p_input_chars integer, p_kind text default 'instrument'
) returns jsonb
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

  if p_kind is null or p_kind not in ('instrument', 'exercise') then
    raise exception 'Geçersiz içe aktarma türü' using errcode = 'check_violation';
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

  insert into public.ai_imports (workspace_id, user_id, kind, model, input_chars)
  values (p_workspace_id, (select auth.uid()), p_kind, v_model, p_input_chars)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'model', v_model, 'remaining', v_limit - v_used - 1);
end $$;

revoke all on function public.begin_ai_import(uuid, integer, text) from public, anon;
grant execute on function public.begin_ai_import(uuid, integer, text) to authenticated, service_role;
