-- Görüşme başına birden çok sesli not (kullanıcı isteği 2026-12-18: "ekleme yapabilsin").
-- Sesler ayrı tabloda; en fazla sayı ayar: sessions.voice_notes_per_session (5).
-- Gizlilik kuralı aynı: yalnız notu yazan uzman.

create table public.session_note_audio (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.session_notes (id) on delete cascade,
  expert_id  uuid not null references public.profiles (id) on delete cascade,
  path       text not null unique check (char_length(path) <= 300),
  seconds    integer not null check (seconds between 1 and 3600),
  created_at timestamptz not null default now()
);
create index session_note_audio_note_idx on public.session_note_audio (note_id, created_at);

-- Eski tek ses sütunlarını taşı.
insert into public.session_note_audio (note_id, expert_id, path, seconds, created_at)
select id, expert_id, audio_path, coalesce(audio_seconds, 1), updated_at
from public.session_notes where audio_path is not null;

drop function public.set_session_note_audio(uuid, text, integer);
drop function public.delete_session_note(uuid);
alter table public.session_notes drop column audio_path, drop column audio_seconds;

alter table public.session_note_audio enable row level security;
create policy session_note_audio_own_read on public.session_note_audio for select to authenticated
  using (expert_id = (select auth.uid()) and exists (
    select 1 from public.session_notes n
    where n.id = note_id and internal.has_ws_role(n.workspace_id, internal.staff_roles())
  ));
grant select on public.session_note_audio to authenticated;

-- Sesli not ekler. Dosya önce depoya yüklenir (yol <uzman>/<not>/...).
create function public.add_session_note_audio(p_note_id uuid, p_path text, p_seconds integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n public.session_notes := internal.my_note(p_note_id);
  v_max integer;
  v_count integer;
  v_id uuid;
begin
  if not (internal.ws_setting(n.workspace_id, 'sessions.voice_notes_enabled', 'true'::jsonb))::boolean then
    raise exception 'Sesli not bu klinikte kapalı.';
  end if;
  if p_path is null or p_path not like n.expert_id::text || '/' || n.id::text || '/%' or p_path like '%..%' then
    raise exception 'Geçersiz dosya yolu.';
  end if;
  v_max := (internal.ws_setting(n.workspace_id, 'sessions.voice_note_max_minutes', '5'::jsonb))::integer * 60;
  -- Kayıt düğmesi sınırda durur; birkaç saniyelik kodlama payı bırakılır.
  if p_seconds is null or p_seconds < 1 or p_seconds > v_max + 5 then
    raise exception 'Sesli not en çok % dakika olabilir.', v_max / 60;
  end if;
  -- Aynı nota eşzamanlı eklemeler sayıyı aşmasın.
  perform 1 from public.session_notes where id = n.id for update;
  select count(*) into v_count from public.session_note_audio where note_id = n.id;
  if v_count >= (internal.ws_setting(n.workspace_id, 'sessions.voice_notes_per_session', '5'::jsonb))::integer then
    raise exception 'Bu görüşme için en fazla % sesli not eklenebilir.',
      (internal.ws_setting(n.workspace_id, 'sessions.voice_notes_per_session', '5'::jsonb))::integer;
  end if;
  insert into public.session_note_audio (note_id, expert_id, path, seconds)
  values (n.id, n.expert_id, p_path, p_seconds) returning id into v_id;
  update public.session_notes set updated_at = now() where id = n.id;
  return v_id;
end $$;

-- Tek sesli notu siler (dosyayı istemci önce depodan siler).
create function public.delete_session_note_audio(p_audio_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_note uuid;
begin
  select note_id into v_note from public.session_note_audio
   where id = p_audio_id and expert_id = (select auth.uid());
  if v_note is null then raise exception 'Kayıt bulunamadı.'; end if;
  perform internal.my_note(v_note);
  delete from public.session_note_audio where id = p_audio_id;
end $$;

-- Notu ve seslerini siler.
create function public.delete_session_note(p_note_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.session_notes := internal.my_note(p_note_id);
begin
  delete from public.session_notes where id = n.id;
end $$;

grant execute on function public.add_session_note_audio(uuid, text, integer),
  public.delete_session_note_audio(uuid), public.delete_session_note(uuid) to authenticated;
