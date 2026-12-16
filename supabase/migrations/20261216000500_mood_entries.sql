-- Ana ekrandaki "Bugün nasıl hissediyorsun?" kayıtları.
-- Gizlilik: danışan kendi kayıtlarını görür, düzenler ve silebilir. Personel
-- yalnız danışanın PAYLAŞTIĞI kayıtları görür (yönetici ya da danışanın uzmanı).
-- Platform yöneticisine politika yok (KVKK: bakım verisi). Denetim günlüğüne
-- yazılmaz, çünkü not metni orada kopyalanmış olurdu.

create table public.mood_entries (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Duygu anahtarı (ör. happy). Liste uygulamada; burada yalnız biçim denetlenir.
  mood         text not null check (mood ~ '^[a-z_]{2,24}$'),
  note         text not null default '' check (char_length(note) <= 8000),
  shared       boolean not null default false,
  created_at   timestamptz not null default now()
);
create index mood_entries_client_idx on public.mood_entries (client_id, created_at desc);
create index mood_entries_shared_idx on public.mood_entries (workspace_id, client_id, created_at desc)
  where shared;

-- Çalışma alanı verilmezse danışanın (en yeni) klinik üyeliği kullanılır.
create function internal.mood_entry_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.workspace_id <> old.workspace_id or new.client_id <> old.client_id
                           or new.mood <> old.mood or new.created_at <> old.created_at) then
    raise exception 'Yalnız not ve paylaşım değiştirilebilir' using errcode = 'check_violation';
  end if;
  if new.workspace_id is null then
    select m.workspace_id into new.workspace_id from public.workspace_members m
    where m.user_id = new.client_id and m.role = 'client' and m.status = 'active'
    order by m.joined_at desc limit 1;
  end if;
  if new.workspace_id is null or not internal.is_member_as(new.workspace_id, new.client_id, '{client}') then
    raise exception 'Danışan bu çalışma alanına bağlı değil' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger mood_entries_defaults before insert or update on public.mood_entries
  for each row execute function internal.mood_entry_defaults();

alter table public.mood_entries enable row level security;

create policy own_all on public.mood_entries for all to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()));

create policy staff_read on public.mood_entries for select to authenticated
  using (
    shared and (
      workspace_id = any ((select internal.my_ws(internal.manager_roles()))::uuid[])
      or (client_id = any ((select internal.my_clients())::uuid[])
          and workspace_id = any ((select internal.my_ws(internal.staff_roles()))::uuid[]))));

grant select, insert, update, delete on public.mood_entries to authenticated;
grant all on public.mood_entries to service_role;
grant execute on function internal.mood_entry_defaults() to authenticated, service_role;
