-- =====================================================================
-- Imustro v2 · Ayarlar, fiyatlar, gelir paylaşımı, denetim kaydı
--
-- Hiçbir iş değeri kodda sabit değil. Hepsi geçerlilik tarihli: bir değer
-- değişince eski satır silinmez, yeni satır bir tarihten itibaren geçerli olur.
-- Ayar anahtarlarının tipi ve sınırları packages/shared/src/settings'te.
-- =====================================================================

-- Darından genişine: uzman > proje > program > seans türü > çalışma alanı > genel.
create type public.setting_scope as enum ('expert', 'project', 'program', 'track', 'workspace', 'global');

create table public.settings (
  id           uuid primary key default gen_random_uuid(),
  key          text not null check (key ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$'),
  scope        public.setting_scope not null,
  -- Genel (platform) ayarında boş; diğer her kapsamda ayarın ait olduğu çalışma alanı.
  workspace_id uuid references public.workspaces (id) on delete cascade,
  -- expert: uzmanın kullanıcı kimliği; project/program/track: ilgili kimlik; workspace/global: boş.
  scope_ref    uuid,
  value        jsonb not null,
  valid_from   timestamptz not null default now(),
  valid_to     timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check ((scope = 'global') = (workspace_id is null)),
  check ((scope in ('global', 'workspace')) = (scope_ref is null)),
  check (valid_to is null or valid_to > valid_from)
);
-- Çözümleyici bir çalışma alanının tüm kayıtlarını tek sorguda alır.
create index settings_ws_idx on public.settings (workspace_id, key, valid_from desc);
create index settings_global_idx on public.settings (key, valid_from desc) where workspace_id is null;

-- Fiyat kalemleri: program, ek hafta, tekli seans, ön görüşme... Ortak katalog.
create table public.price_items (
  code        text primary key check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name        text not null,
  description text not null default ''
);

create table public.price_lists (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  item_code    text not null references public.price_items (code),
  -- Boşsa tüm seans türleri / tüm projeler için geçerli.
  track_id     uuid references public.tracks (id) on delete cascade,
  project_id   uuid,
  amount_kurus bigint not null check (amount_kurus >= 0),
  currency     char(3) not null default 'TRY' check (currency = 'TRY'),
  -- Taksit/peşin seçenekleri, indirim oranı gibi ayrıntılar (şemayı ortak paket belirler).
  options      jsonb not null default '{}' check (jsonb_typeof(options) = 'object'),
  valid_from   timestamptz not null default now(),
  valid_to     timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade,
  check (valid_to is null or valid_to > valid_from)
);
create index price_lists_lookup_idx on public.price_lists (workspace_id, item_code, valid_from desc);

-- Gelir paylaşımı: yalnız platformun kendi hizmetinde (pazar yeri) kullanılır.
create table public.revenue_splits (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  item_code       text not null references public.price_items (code),
  expert_share_bp integer not null check (expert_share_bp between 0 and 10000),
  basis           text not null check (basis in ('gross', 'net_of_vat', 'net_of_vat_and_fees')),
  valid_from      timestamptz not null default now(),
  valid_to        timestamptz,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (valid_to is null or valid_to > valid_from)
);
create index revenue_splits_lookup_idx on public.revenue_splits (workspace_id, item_code, valid_from desc);

-- Geçmiş fiyat/oran satırları değiştirilemez; yalnız kapanış tarihi (valid_to)
-- bir kez verilebilir. Böylece geçmiş siparişlerin hesabı her zaman yeniden üretilebilir.
create function internal.guard_effective_dated() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.valid_from <= now()
       and (old.workspace_id is null or exists (select 1 from public.workspaces where id = old.workspace_id)) then
      raise exception 'Yürürlüğe girmiş kayıt silinemez; valid_to ile kapatın' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if old.valid_from <= now()
     and (to_jsonb(new) - 'valid_to') is distinct from (to_jsonb(old) - 'valid_to') then
    raise exception 'Yürürlüğe girmiş kayıt değiştirilemez; yeni kayıt ekleyin' using errcode = 'check_violation';
  end if;
  if old.valid_to is not null and new.valid_to is distinct from old.valid_to and old.valid_to <= now() then
    raise exception 'Kapanmış kayıt yeniden açılamaz' using errcode = 'check_violation';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings', 'price_lists', 'revenue_splits'] loop
    execute format(
      'create trigger %1$s_effective_dated before update or delete on public.%1$s
         for each row execute function internal.guard_effective_dated()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Denetim kaydı: kim, ne zaman, hangi çalışma alanında, neyi değiştirdi.
-- Sadece eklenir.
-- ---------------------------------------------------------------------
create table public.audit_log (
  id           bigint generated always as identity primary key,
  workspace_id uuid,
  actor_id     uuid,
  action       text not null,
  table_name   text not null,
  row_id       text,
  old_row      jsonb,
  new_row      jsonb,
  at           timestamptz not null default now()
);
create index audit_log_ws_idx on public.audit_log (workspace_id, at desc);
create index audit_log_table_row_idx on public.audit_log (table_name, row_id);
create index audit_log_at_idx on public.audit_log using brin (at);  -- zaman sıralı tablo için ucuz indeks

create function internal.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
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

create function internal.forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception '% tablosu yalnız eklemeye açıktır', tg_table_name using errcode = 'check_violation';
end $$;
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function internal.forbid_change();
