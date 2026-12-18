-- Ajanda "notu var" işareti için hesaplanmış alan: notun metni indirilmeden
-- yalnız var/yok bilgisi döner. security invoker: session_notes ve
-- session_note_audio RLS'si aynen geçerli (yalnız yazan uzman görür).
create or replace function public.has_content(n public.session_notes)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select btrim(n.body) <> ''
      or exists (select 1 from public.session_note_audio a where a.note_id = n.id);
$$;

revoke all on function public.has_content(public.session_notes) from public;
grant execute on function public.has_content(public.session_notes) to authenticated;
