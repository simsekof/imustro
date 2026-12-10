-- =====================================================================
-- Imustro v1 · Kayıt (enrollment), haftalık ilerleme, yolculuk günlüğü
-- =====================================================================

create type public.enrollment_status as enum
  ('pending_intake', 'pending_payment', 'active', 'frozen', 'completed', 'cancelled');
create type public.enrollment_week_state as enum
  ('locked', 'open', 'session_done', 'goals_met', 'repeat');

create table public.enrollments (
  id                 uuid primary key default gen_random_uuid(),
  client_id          uuid not null references public.profiles (id) on delete restrict,
  -- Bireyselde danışan seçer; kurumsal projede yönetici atar (o zamana kadar boş).
  expert_id          uuid references public.experts (user_id) on delete restrict,
  program_version_id uuid not null references public.program_versions (id) on delete restrict,
  track_code         text not null references public.tracks (code),
  -- Varsayılan ilk modül; dönen danışan ileri modülden başlayabilir.
  start_module_id    uuid not null,
  project_id         uuid references public.projects (id) on delete restrict,
  status             public.enrollment_status not null default 'pending_intake',
  repeats_used       integer not null default 0 check (repeats_used >= 0),
  started_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (start_module_id, program_version_id)
    references public.modules (id, program_version_id)
);
-- RLS kuralları bu sütunlarla süzer: indeksler sorgu maliyetini düşük tutar.
create index enrollments_client_idx on public.enrollments (client_id);
create index enrollments_expert_idx on public.enrollments (expert_id) where expert_id is not null;
create index enrollments_project_idx on public.enrollments (project_id) where project_id is not null;
-- Bir danışanın aynı anda tek bir sürmekte olan programı olur.
create unique index enrollments_one_running on public.enrollments (client_id)
  where status in ('pending_intake', 'pending_payment', 'active', 'frozen');
create trigger enrollments_touch before update on public.enrollments
  for each row execute function internal.touch_updated_at();

-- Kayıt yalnız yayındaki bir sürüme yapılır.
create function internal.assert_enrollable_version() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.program_version_id <> old.program_version_id then
    if not exists (select 1 from public.program_versions
                   where id = new.program_version_id and status = 'published') then
      raise exception 'Kayıt yalnız yayındaki program sürümüne yapılabilir' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger enrollments_version_check before insert or update on public.enrollments
  for each row execute function internal.assert_enrollable_version();

-- Danışanın yaşadığı haftalar, sırayla. Tekrar edilen hafta yeni bir satırdır
-- (aynı week_id, attempt + 1); program böylece uzar ve geçmiş kaybolmaz.
create table public.enrollment_weeks (
  id                 uuid primary key default gen_random_uuid(),
  enrollment_id      uuid not null references public.enrollments (id) on delete cascade,
  program_version_id uuid not null,
  week_id            uuid not null,
  seq                integer not null check (seq > 0),
  attempt            integer not null default 1 check (attempt > 0),
  state              public.enrollment_week_state not null default 'locked',
  repeat_paid        boolean not null default false,
  opened_at          timestamptz,
  closed_at          timestamptz,
  foreign key (week_id, program_version_id)
    references public.weeks (id, program_version_id),
  unique (enrollment_id, seq),
  unique (enrollment_id, week_id, attempt)
);
create index enrollment_weeks_open_idx on public.enrollment_weeks (enrollment_id) where state = 'open';

-- Haftanın sürümü kaydın sürümüyle aynı olmalı.
create function internal.assert_week_matches_enrollment() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from public.enrollments
                 where id = new.enrollment_id and program_version_id = new.program_version_id) then
    raise exception 'Hafta, kaydın program sürümüne ait değil' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger enrollment_weeks_version_check before insert or update on public.enrollment_weeks
  for each row execute function internal.assert_week_matches_enrollment();

-- ---------------------------------------------------------------------
-- Yolculuk günlüğü: hafta açıldı, tekrar, kural tetiklendi, bildirim...
-- Sadece eklenir; raporlama ve denetim buradan beslenir.
-- ---------------------------------------------------------------------
create table public.journey_events (
  id            bigint generated always as identity primary key,
  enrollment_id uuid not null references public.enrollments (id) on delete cascade,
  type          text not null check (type ~ '^[a-z][a-z0-9_.]{1,63}$'),
  payload       jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  actor_id      uuid,
  at            timestamptz not null default now()
);
create index journey_events_enrollment_idx on public.journey_events (enrollment_id, at);
create trigger journey_events_append_only before update or delete on public.journey_events
  for each row execute function internal.forbid_change();
-- Not: kayıt silinince (cascade) günlük de silinir; bu yalnız KVKK silme talebinde olur
-- ve forbid_change tetikleyicisi cascade silmede de çalışır. Silme talebi Aşama 8'de
-- ayrı bir yetkili fonksiyonla, tetikleyiciyi bilinçli devre dışı bırakarak yapılacak.
