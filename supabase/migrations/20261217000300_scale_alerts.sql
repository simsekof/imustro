-- =====================================================================
-- Ölçeğe özel uyarı puanı (kullanıcı kararı 2026-12-17).
--
-- Ortak "ölçek uyarı eşiği" ayarı kaldırıldı (hiçbir yere bağlı değildi).
-- Her klinik, kullandığı her ölçek için toplam ve alt ölçek puanlarına
-- "… ve üstü" / "… ve altı" sınırı girer. Sınır ölçek sürümünün DIŞINDA
-- saklanır: yayındaki ölçek yeni sürüm açmadan değiştirilir, değişiklik
-- yalnız sonraki doldurmaları etkiler. Kütüphane ölçeğinde de her klinik
-- kendi sınırını girer (anahtar: klinik + ölçek).
--
-- Uyarı sunucuda, doldurma kaydedilince doğar (program kaydı olmayan
-- doğrudan atamalarda da). Danışana kapalı: sınırlar da uyarılar da yalnız
-- personel tarafından okunur. Program kurallarındaki alert_expert ayrıca
-- çalışmaya devam eder; ekranlar aynı doldurma için tek uyarı gösterir.
-- =====================================================================

create function internal.valid_alert_rules(r jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(r) = 'object'
    and (select count(*) from jsonb_object_keys(r)) <= 21
    and not exists (
      select 1 from jsonb_each(r) e
      where e.key !~ '^(total|[a-z][a-z0-9_]{0,31})$'
         or jsonb_typeof(e.value) <> 'object'
         or coalesce(e.value ->> 'op', '') not in ('gte', 'lte')
         or jsonb_typeof(e.value -> 'value') <> 'number'
         or (select count(*) from jsonb_object_keys(e.value)) <> 2)
$$;

create table public.instrument_alerts (
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  instrument_id uuid not null references public.instruments (id) on delete cascade,
  rules         jsonb not null check (internal.valid_alert_rules(rules) and rules <> '{}'),
  updated_by    uuid references public.profiles (id) on delete set null,
  updated_at    timestamptz not null default now(),
  primary key (workspace_id, instrument_id)
);
alter table public.instrument_alerts enable row level security;
-- Yalnız o kliniğin personeli okur; yazma yalnız aşağıdaki fonksiyonla.
create policy staff_read on public.instrument_alerts for select to authenticated
  using (workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]));
grant select on public.instrument_alerts to authenticated;
grant all on public.instrument_alerts to service_role;

-- Sınırları kaydet ({} = uyarı yok, satır silinir). Ölçeğin olası puan
-- aralığı panelde denetlenir; burada biçim ve yetki denetlenir.
create function public.set_instrument_alerts(p_workspace_id uuid, p_instrument_id uuid, p_rules jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not p_workspace_id = any (internal.my_ws(internal.staff_roles())) then
    raise exception 'Bu klinikte uyarı puanı giremezsiniz' using errcode = 'insufficient_privilege';
  end if;
  if not exists (
    select 1 from public.instruments i
    where i.id = p_instrument_id and (i.workspace_id = p_workspace_id or i.visibility = 'library')
  ) then
    raise exception 'Ölçek bulunamadı' using errcode = 'no_data_found';
  end if;
  if p_rules is null or not internal.valid_alert_rules(p_rules) then
    raise exception 'Uyarı puanı biçimi geçersiz' using errcode = 'check_violation';
  end if;
  if p_rules = '{}' then
    delete from public.instrument_alerts
    where workspace_id = p_workspace_id and instrument_id = p_instrument_id;
    return;
  end if;
  insert into public.instrument_alerts (workspace_id, instrument_id, rules, updated_by)
  values (p_workspace_id, p_instrument_id, p_rules, auth.uid())
  on conflict (workspace_id, instrument_id)
  do update set rules = excluded.rules, updated_by = excluded.updated_by, updated_at = now();
end $$;
grant execute on function public.set_instrument_alerts(uuid, uuid, jsonb) to authenticated;

-- Doğan uyarılar: doldurma başına en çok bir satır, yalnız eklenir.
create table public.assessment_alerts (
  response_id   uuid primary key references public.assessment_responses (id) on delete cascade,
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  client_id     uuid not null references public.profiles (id) on delete cascade,
  instrument_id uuid not null references public.instruments (id) on delete cascade,
  -- [{scale, score, op, value}]
  hits          jsonb not null check (jsonb_typeof(hits) = 'array' and jsonb_array_length(hits) > 0),
  created_at    timestamptz not null default now()
);
create index assessment_alerts_ws_idx on public.assessment_alerts (workspace_id, created_at desc);
create index assessment_alerts_client_idx on public.assessment_alerts (client_id, created_at desc);
create trigger assessment_alerts_append_only before update on public.assessment_alerts
  for each row execute function internal.forbid_change();
alter table public.assessment_alerts enable row level security;
-- Danışan göremez (politika yok). Yönetici ya da danışanın uzmanı görür.
create policy staff_read on public.assessment_alerts for select to authenticated
  using (
    workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
    or (client_id = any ((select internal.my_clients())::uuid[])
        and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[])));
grant select on public.assessment_alerts to authenticated;
grant all on public.assessment_alerts to service_role;

-- Doldurma kaydedilince: o kliniğin sınırlarıyla karşılaştır. TS karşılığı
-- packages/shared/src/assessments/alerts.ts checkAlerts (aynı kural).
create function internal.raise_assessment_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_rules jsonb;
  v_hits  jsonb := '[]';
  e       record;
  v       numeric;
  lim     numeric;
begin
  -- Paylaşılmayan doldurma personele hiç görünmez; uyarısı da olmaz.
  if not new.shared then return new; end if;
  select rules into v_rules from public.instrument_alerts
  where workspace_id = new.workspace_id and instrument_id = new.instrument_id;
  if v_rules is null then return new; end if;
  for e in select * from jsonb_each(v_rules) loop
    v := case when e.key = 'total' then (new.scores ->> 'total')::numeric
              else (new.scores #>> array['subscales', e.key])::numeric end;
    continue when v is null;
    lim := (e.value ->> 'value')::numeric;
    if (e.value ->> 'op' = 'gte' and v >= lim) or (e.value ->> 'op' = 'lte' and v <= lim) then
      v_hits := v_hits || jsonb_build_array(jsonb_build_object(
        'scale', e.key, 'score', v, 'op', e.value ->> 'op', 'value', lim));
    end if;
  end loop;
  if jsonb_array_length(v_hits) > 0 then
    insert into public.assessment_alerts (response_id, workspace_id, client_id, instrument_id, hits)
    values (new.id, new.workspace_id, new.client_id, new.instrument_id, v_hits)
    on conflict (response_id) do nothing;
  end if;
  return new;
end $$;
create trigger assessment_responses_alert after insert on public.assessment_responses
  for each row execute function internal.raise_assessment_alert();
