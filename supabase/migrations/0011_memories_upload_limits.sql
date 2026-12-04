-- Enforce Memories upload restrictions in Storage itself, not only in the admin UI.
create or replace function public.memory_upload_allowed(p_mime_type text, p_file_size bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used bigint;
begin
  if auth.uid() is null or not public.has_permission('manage_memories') then
    return false;
  end if;

  if p_file_size is null or p_file_size <= 0 then
    return false;
  end if;

  if p_mime_type like 'image/%' then
    if p_mime_type not in ('image/jpeg','image/png','image/webp','image/heic') or p_file_size > 15728640 then
      return false;
    end if;
  elsif p_mime_type like 'video/%' then
    if p_mime_type not in ('video/mp4','video/quicktime','video/webm') or p_file_size > 209715200 then
      return false;
    end if;
  else
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('rewind-memories-quota'));

  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
    into v_used
  from storage.objects o
  where o.bucket_id = 'rewind-memories';

  return v_used + p_file_size <= 2147483648;
exception
  when others then
    return false;
end;
$$;

revoke all on function public.memory_upload_allowed(text, bigint) from public;
revoke all on function public.memory_upload_allowed(text, bigint) from anon;
grant execute on function public.memory_upload_allowed(text, bigint) to authenticated;

drop policy if exists "memory managers can upload gallery files" on storage.objects;
create policy "memory managers can upload gallery files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'rewind-memories'
  and public.memory_upload_allowed(metadata ->> 'mimetype', (metadata ->> 'size')::bigint)
);
