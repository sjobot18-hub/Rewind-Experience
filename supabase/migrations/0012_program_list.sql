create table public.program_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  location text not null check (location in ('beach', 'apartment')),
  activity text not null check (length(trim(activity)) > 0),
  description text,
  starts_at time,
  ends_at time,
  person_in_charge text,
  sort_order integer not null default 0,
  created_by uuid references public.admin_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint program_item_time_order check (starts_at is null or ends_at is null or ends_at >= starts_at)
);

create index idx_program_items_event_location_order
  on public.program_items(event_id, location, sort_order, starts_at);

alter table public.program_items enable row level security;

revoke all on table public.program_items from anon, authenticated;
grant select, insert, update, delete on table public.program_items to authenticated;

create policy "event admins can view program items"
  on public.program_items for select to authenticated
  using (public.is_active_admin() and public.has_permission('manage_event_settings'));

create policy "event admins can create program items"
  on public.program_items for insert to authenticated
  with check (
    public.is_active_admin()
    and public.has_permission('manage_event_settings')
    and (created_by is null or created_by = auth.uid())
  );

create policy "event admins can update program items"
  on public.program_items for update to authenticated
  using (public.is_active_admin() and public.has_permission('manage_event_settings'))
  with check (public.is_active_admin() and public.has_permission('manage_event_settings'));

create policy "event admins can delete program items"
  on public.program_items for delete to authenticated
  using (public.is_active_admin() and public.has_permission('manage_event_settings'));
