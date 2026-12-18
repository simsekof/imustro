-- Görüşme notları (kullanıcı onayı 2026-12-18, tasarım: görüşme sırasında yazılı not,
-- görüşme bitince yazılı + sesli not, danışan sayfasında "Görüşme notları").
--
-- Gizlilik: notu YALNIZ yazan uzman okur, yazar, siler. Danışan, klinik yöneticisi,
-- başka uzman ve platform göremez (varlığını da). Yazma yalnız RPC'lerle; RPC randevunun
-- uzmanı olduğunu sunucuda doğrular. Görüşmenin kendisi hiçbir zaman kaydedilmez:
-- ses, uzmanın görüşmeden sonra kendi anlatımıdır.
--
-- Ses dosyası: KAPALI Supabase Storage kovası "session-notes" (herkese açık R2 değil).
-- Yol: <uzman>/<not>/<dosya>; erişim aynı kurala bağlı, dinleme kısa ömürlü imzalı adresle.
-- Dosya silme Storage API'den (istemci) yapılır; RPC eski yolu döndürür.

create table public.session_notes (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  appointment_id uuid not null unique references public.appointments (id) on delete cascade,
  expert_id      uuid not null references public.profiles (id) on delete cascade,
  client_id      uuid not null references public.profiles (id) on delete cascade,
  body           text not null default '' check (char_length(body) <= 20000),
  audio_path     text check (audio_path is null or char_length(audio_path) <= 300),
  audio_seconds  integer check (audio_seconds is null or audio_seconds between 1 and 3600),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index session_notes_expert_client_idx on public.session_notes (expert_id, client_id, created_at desc);

alter table public.session_notes enable row level security;
-- Tek okuma kuralı: yazan uzman ve hâlâ o çalışma alanında personel.
create policy session_notes_own_read on public.session_notes for select to authenticated
  using (expert_id = (select auth.uid()) and internal.has_ws_role(workspace_id, internal.staff_roles()));
grant select on public.session_notes to authenticated;

-- Randevunun uzmanı mı? (çağıran adına)
create function internal.my_appointment(p_appointment_id uuid) returns public.appointments
language plpgsql stable security definer set search_path = '' as $$
declare v public.appointments;
begin
  select * into v from public.appointments where id = p_appointment_id;
  if v.id is null or v.expert_id <> (select auth.uid())
     or not internal.has_ws_role(v.workspace_id, internal.staff_roles()) then
    raise exception 'Bu randevuya not yazamazsın.';
  end if;
  return v;
end $$;

create function internal.my_note(p_note_id uuid) returns public.session_notes
language plpgsql stable security definer set search_path = '' as $$
declare v public.session_notes;
begin
  select * into v from public.session_notes where id = p_note_id;
  if v.id is null or v.expert_id <> (select auth.uid())
     or not internal.has_ws_role(v.workspace_id, internal.staff_roles()) then
    raise exception 'Not bulunamadı.';
  end if;
  return v;
end $$;

-- Yazılı notu kaydeder (yoksa oluşturur). Not kimliğini döndürür.
create function public.save_session_note(p_appointment_id uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments := internal.my_appointment(p_appointment_id);
  v_id uuid;
begin
  if char_length(coalesce(p_body, '')) > 20000 then raise exception 'Not çok uzun.'; end if;
  insert into public.session_notes (workspace_id, appointment_id, expert_id, client_id, body)
  values (a.workspace_id, a.id, a.expert_id, a.client_id, coalesce(p_body, ''))
  on conflict (appointment_id) do update
    set body = excluded.body, updated_at = now()
    where public.session_notes.expert_id = excluded.expert_id
  returning id into v_id;
  if v_id is null then raise exception 'Bu randevuya not yazamazsın.'; end if;
  return v_id;
end $$;

-- Sesli notu bağlar (p_path null = kaldır). Eski dosya yolunu döndürür; istemci siler.
create function public.set_session_note_audio(p_note_id uuid, p_path text, p_seconds integer)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  n public.session_notes := internal.my_note(p_note_id);
  v_max integer;
begin
  if p_path is not null then
    if not (internal.ws_setting(n.workspace_id, 'sessions.voice_notes_enabled', 'true'::jsonb))::boolean then
      raise exception 'Sesli not bu klinikte kapalı.';
    end if;
    if p_path not like n.expert_id::text || '/' || n.id::text || '/%' or p_path like '%..%' then
      raise exception 'Geçersiz dosya yolu.';
    end if;
    v_max := (internal.ws_setting(n.workspace_id, 'sessions.voice_note_max_minutes', '5'::jsonb))::integer * 60;
    -- Kayıt düğmesi sınırda durur; birkaç saniyelik kodlama payı bırakılır.
    if p_seconds is null or p_seconds < 1 or p_seconds > v_max + 5 then
      raise exception 'Sesli not en çok % dakika olabilir.', v_max / 60;
    end if;
  end if;
  update public.session_notes
     set audio_path = p_path, audio_seconds = case when p_path is null then null else p_seconds end,
         updated_at = now()
   where id = n.id;
  return case when n.audio_path is distinct from p_path then n.audio_path end;
end $$;

-- Notu siler; silinmesi gereken ses dosyasının yolunu döndürür.
create function public.delete_session_note(p_note_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare n public.session_notes := internal.my_note(p_note_id);
begin
  delete from public.session_notes where id = n.id;
  return n.audio_path;
end $$;

revoke all on function internal.my_appointment(uuid), internal.my_note(uuid) from public;
grant execute on function public.save_session_note(uuid, text),
  public.set_session_note_audio(uuid, text, integer), public.delete_session_note(uuid) to authenticated;

-- Kapalı depo (Supabase Storage). Boyut ve biçim sınırı kovada: 15 dk × 48 kbit/sn ≈ 5,4 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('session-notes', 'session-notes', false, 6291456,
        array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/mpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Dosya yolu <uzman>/<not>/...: yalnız o uzman ve not hâlâ onunsa.
create function internal.session_note_object_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.session_notes n
    where (storage.foldername(p_name))[1] = (select auth.uid())::text
      and n.id::text = (storage.foldername(p_name))[2]
      and n.expert_id = (select auth.uid())
      and internal.has_ws_role(n.workspace_id, internal.staff_roles())
  );
$$;
grant execute on function internal.session_note_object_ok(text) to authenticated;

create policy session_notes_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'session-notes' and internal.session_note_object_ok(name));
create policy session_notes_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'session-notes' and internal.session_note_object_ok(name));
create policy session_notes_audio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'session-notes' and internal.session_note_object_ok(name));
