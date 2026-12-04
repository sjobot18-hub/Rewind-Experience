-- Rewind Memories: member access and private event galleries.
-- This migration is intentionally separate from the finance/event schema.

create table public.memory_members (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  approved_at timestamptz,
  approved_by uuid references public.admin_profiles(id),
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index memory_members_status_created_idx on public.memory_members(status, created_at desc);

create table public.memory_albums (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events(id) on delete set null,
  title text not null,
  description text,
  cover_path text,
  is_published boolean not null default false,
  created_by uuid not null references public.admin_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index memory_albums_published_idx on public.memory_albums(is_published, created_at desc);

create table public.memory_uploads (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.memory_albums(id) on delete cascade,
  storage_path text not null unique,
  original_name text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 209715200),
  caption text,
  uploaded_by uuid not null references public.admin_profiles(id),
  created_at timestamptz not null default now()
);

create index memory_uploads_album_created_idx on public.memory_uploads(album_id, created_at desc);

create or replace function public.handle_memory_member_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'account_type', '') = 'memory_member' then
    insert into public.memory_members(id, full_name, email)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
      new.email
    )
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_memory_member on auth.users;
create trigger on_auth_user_created_memory_member
after insert on auth.users
for each row execute function public.handle_memory_member_signup();

alter table public.memory_members enable row level security;
alter table public.memory_albums enable row level security;
alter table public.memory_uploads enable row level security;

create policy "members can view their own membership"
on public.memory_members for select to authenticated
using (id = (select auth.uid()));

create policy "memory managers can view members"
on public.memory_members for select to authenticated
using (public.has_permission('manage_memories'));

create policy "memory managers can update member approvals"
on public.memory_members for update to authenticated
using (public.has_permission('manage_memories'))
with check (public.has_permission('manage_memories'));

create policy "approved members and memory managers can view published albums"
on public.memory_albums for select to authenticated
using (
  (is_published and exists (
    select 1 from public.memory_members mm
    where mm.id = (select auth.uid()) and mm.status = 'approved'
  ))
  or public.has_permission('manage_memories')
);

create policy "memory managers can create albums"
on public.memory_albums for insert to authenticated
with check (public.has_permission('manage_memories'));

create policy "memory managers can update albums"
on public.memory_albums for update to authenticated
using (public.has_permission('manage_memories'))
with check (public.has_permission('manage_memories'));

create policy "memory managers can delete albums"
on public.memory_albums for delete to authenticated
using (public.has_permission('manage_memories'));

create policy "approved members and memory managers can view album media"
on public.memory_uploads for select to authenticated
using (
  exists (
    select 1 from public.memory_albums a
    where a.id = album_id
      and (
        (a.is_published and exists (
          select 1 from public.memory_members mm
          where mm.id = (select auth.uid()) and mm.status = 'approved'
        ))
        or public.has_permission('manage_memories')
      )
  )
);

create policy "memory managers can insert media records"
on public.memory_uploads for insert to authenticated
with check (public.has_permission('manage_memories'));

create policy "memory managers can delete media records"
on public.memory_uploads for delete to authenticated
using (public.has_permission('manage_memories'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'rewind-memories',
  'rewind-memories',
  false,
  209715200,
  array['image/jpeg','image/png','image/webp','image/heic','video/mp4','video/quicktime','video/webm']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 209715200,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "memory managers can upload gallery files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'rewind-memories'
  and public.has_permission('manage_memories')
);

create policy "approved members can read published gallery files"
on storage.objects for select to authenticated
using (
  bucket_id = 'rewind-memories'
  and exists (
    select 1
    from public.memory_uploads mu
    join public.memory_albums ma on ma.id = mu.album_id
    join public.memory_members mm on mm.id = (select auth.uid())
    where mu.storage_path = name
      and ma.is_published = true
      and mm.status = 'approved'
  )
);

create policy "memory managers can read all gallery files"
on storage.objects for select to authenticated
using (
  bucket_id = 'rewind-memories'
  and public.has_permission('manage_memories')
);

create policy "memory managers can delete gallery files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'rewind-memories'
  and public.has_permission('manage_memories')
);

grant select, insert, update, delete on public.memory_albums to authenticated;
grant select, insert, delete on public.memory_uploads to authenticated;
grant select, update on public.memory_members to authenticated;
