create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  starts_on date not null,
  ends_on date not null,
  join_code text not null unique,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  active_from date not null default current_date,
  active_until date,
  primary key (trip_id, user_id),
  check (active_until is null or active_until >= active_from)
);

create table public.trip_join_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id),
  unique (trip_id, user_id)
);

create unique index trip_join_requests_one_pending
  on public.trip_join_requests (trip_id, user_id)
  where status = 'pending';

create table public.trip_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  position integer not null check (position >= 0),
  city text not null check (length(trim(city)) between 1 and 100),
  detail text not null default '',
  visit_date text not null default '',
  transport text not null default '',
  duration text not null default '',
  icon text not null default '📍',
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now(),
  unique (trip_id, position),
  check ((latitude is null and longitude is null) or
    (latitude between -90 and 90 and longitude between -180 and 180))
);

create table public.trip_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  amount_minor bigint not null check (amount_minor > 0),
  paid_by_user_id uuid not null references auth.users (id),
  spent_on date not null,
  category text not null check (category in ('Stay', 'Food', 'Transport', 'Activities', 'Shopping', 'Other')),
  created_by uuid not null references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.trip_expense_splits (
  expense_id uuid not null references public.trip_expenses (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  share_minor bigint not null check (share_minor >= 0),
  primary key (expense_id, user_id)
);

create index trip_members_user_id on public.trip_members (user_id);
create index trip_expenses_trip_date on public.trip_expenses (trip_id, spent_on desc);
create index trip_join_requests_trip_status on public.trip_join_requests (trip_id, status);

create or replace function public.is_trip_member(target_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = target_trip_id and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_trip_admin(target_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = target_trip_id
      and user_id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.can_view_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_members mine
    join public.trip_members theirs on theirs.trip_id = mine.trip_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = target_user_id
  ) or exists (
    select 1
    from public.trip_join_requests request
    where request.user_id = target_user_id
      and request.status = 'pending'
      and public.is_trip_admin(request.trip_id)
  );
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Traveler'
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_user();

insert into public.profiles (id, full_name)
select
  id,
  coalesce(
    nullif(trim(raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(email, ''), '@', 1), ''),
    'Traveler'
  )
from auth.users
on conflict (id) do nothing;

create or replace function public.create_trip(p_name text, p_starts_on date, p_ends_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_trip_id uuid;
  new_join_code text;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'TRIP_NAME_INVALID';
  end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'TRIP_DATES_INVALID';
  end if;

  loop
    new_join_code := upper(encode(extensions.gen_random_bytes(5), 'hex'));
    exit when not exists (select 1 from public.trips where join_code = new_join_code);
  end loop;

  insert into public.trips (name, starts_on, ends_on, join_code, created_by)
  values (trim(p_name), p_starts_on, p_ends_on, new_join_code, auth.uid())
  returning id into new_trip_id;

  insert into public.trip_members (trip_id, user_id, role, active_from)
  values (new_trip_id, auth.uid(), 'admin', p_starts_on);

  return new_trip_id;
end;
$$;

create or replace function public.request_to_join(p_join_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_trip_id uuid;
  request_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED';
  end if;

  select id into target_trip_id
  from public.trips
  where join_code = upper(trim(p_join_code));

  if target_trip_id is null then
    raise exception 'GROUP_CODE_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.trip_members
    where trip_id = target_trip_id and user_id = auth.uid()
  ) then
    raise exception 'ALREADY_A_MEMBER';
  end if;

  insert into public.trip_join_requests (trip_id, user_id)
  values (target_trip_id, auth.uid())
  on conflict (trip_id, user_id) do update
    set status = 'pending', requested_at = now(), reviewed_at = null, reviewed_by = null
    where trip_join_requests.status = 'rejected'
  returning id into request_id;

  if request_id is null then
    select id into request_id
    from public.trip_join_requests
    where trip_id = target_trip_id and user_id = auth.uid();
  end if;
  return request_id;
end;
$$;

create or replace function public.review_join_request(p_request_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.trip_join_requests%rowtype;
  trip_start date;
begin
  select * into request_row
  from public.trip_join_requests
  where id = p_request_id
  for update;

  if request_row.id is null or not public.is_trip_admin(request_row.trip_id) then
    raise exception 'JOIN_REQUEST_NOT_FOUND_OR_FORBIDDEN';
  end if;
  if request_row.status <> 'pending' then
    raise exception 'JOIN_REQUEST_ALREADY_REVIEWED';
  end if;
  if request_row.user_id = auth.uid() then
    raise exception 'CANNOT_APPROVE_OWN_REQUEST';
  end if;

  if p_approve then
    select starts_on into trip_start from public.trips where id = request_row.trip_id;
    insert into public.trip_members (trip_id, user_id, role, active_from)
    values (request_row.trip_id, request_row.user_id, 'member', greatest(current_date, trip_start))
    on conflict (trip_id, user_id) do nothing;
  end if;

  update public.trip_join_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = p_request_id;
end;
$$;

create or replace function public.add_trip_stop(
  p_trip_id uuid,
  p_city text,
  p_detail text,
  p_visit_date text,
  p_transport text,
  p_duration text,
  p_icon text,
  p_latitude double precision,
  p_longitude double precision
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  stop_id uuid;
begin
  if not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if p_city is null or length(trim(p_city)) not between 1 and 100 then
    raise exception 'STOP_CITY_INVALID';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180)) then
    raise exception 'STOP_COORDINATES_INVALID';
  end if;

  insert into public.trip_stops (
    trip_id, position, city, detail, visit_date, transport, duration, icon, latitude, longitude
  )
  select p_trip_id, coalesce(max(position), -1) + 1, trim(p_city), coalesce(p_detail, ''),
    coalesce(p_visit_date, ''), coalesce(p_transport, ''), coalesce(p_duration, ''),
    coalesce(nullif(p_icon, ''), '📍'), p_latitude, p_longitude
  from public.trip_stops
  where trip_id = p_trip_id
  returning id into stop_id;

  return stop_id;
end;
$$;

create or replace function public.create_trip_expense(
  p_trip_id uuid,
  p_title text,
  p_amount_minor bigint,
  p_paid_by_user_id uuid,
  p_spent_on date,
  p_category text,
  p_splits jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  expense_id uuid;
  splits_total bigint;
  split_count integer;
  distinct_split_count integer;
  trip_start date;
  trip_end date;
begin
  if not public.is_trip_member(p_trip_id) then
    raise exception 'TRIP_MEMBERSHIP_REQUIRED';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 9007199254740991 then
    raise exception 'EXPENSE_AMOUNT_INVALID';
  end if;
  if p_title is null or length(trim(p_title)) not between 1 and 120 then
    raise exception 'EXPENSE_TITLE_INVALID';
  end if;
  if p_category not in ('Stay', 'Food', 'Transport', 'Activities', 'Shopping', 'Other') then
    raise exception 'EXPENSE_CATEGORY_INVALID';
  end if;
  select starts_on, ends_on into trip_start, trip_end
  from public.trips where id = p_trip_id;
  if p_spent_on is null or p_spent_on < trip_start or p_spent_on > trip_end then
    raise exception 'EXPENSE_DATE_OUTSIDE_TRIP';
  end if;
  if not exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_paid_by_user_id
      and active_from <= p_spent_on and (active_until is null or active_until >= p_spent_on)
  ) then
    raise exception 'EXPENSE_PAYER_NOT_ELIGIBLE';
  end if;
  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'EXPENSE_SPLITS_INVALID';
  end if;

  select coalesce(sum(split.share_minor), 0), count(*), count(distinct split.user_id)
  into splits_total, split_count, distinct_split_count
  from jsonb_to_recordset(p_splits) as split(user_id uuid, share_minor bigint);

  if split_count <> distinct_split_count or splits_total <> p_amount_minor then
    raise exception 'EXPENSE_SPLITS_DO_NOT_MATCH';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_splits) as split(user_id uuid, share_minor bigint)
    where split.user_id is null     or split.share_minor is null or split.share_minor < 0 or split.share_minor > 9007199254740991
      or not exists (
        select 1 from public.trip_members member
        where member.trip_id = p_trip_id and member.user_id = split.user_id
          and member.active_from <= p_spent_on
          and (member.active_until is null or member.active_until >= p_spent_on)
      )
  ) then
    raise exception 'EXPENSE_SPLIT_MEMBER_NOT_ELIGIBLE';
  end if;

  insert into public.trip_expenses (trip_id, title, amount_minor, paid_by_user_id, spent_on, category)
  values (p_trip_id, trim(p_title), p_amount_minor, p_paid_by_user_id, p_spent_on, p_category)
  returning id into expense_id;

  insert into public.trip_expense_splits (expense_id, user_id, share_minor)
  select expense_id, split.user_id, split.share_minor
  from jsonb_to_recordset(p_splits) as split(user_id uuid, share_minor bigint);

  return expense_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_join_requests enable row level security;
alter table public.trip_stops enable row level security;
alter table public.trip_expenses enable row level security;
alter table public.trip_expense_splits enable row level security;

create policy "Profiles are visible to tripmates and approvers"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.can_view_profile(id));
create policy "Users update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Trips are visible to members"
  on public.trips for select to authenticated
  using (public.is_trip_member(id));
create policy "Trip names are visible to join requesters"
  on public.trips for select to authenticated
  using (
    exists (
      select 1 from public.trip_join_requests request
      where request.trip_id = id and request.user_id = (select auth.uid())
    )
  );
create policy "Memberships are visible to trip members"
  on public.trip_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_trip_member(trip_id));

create policy "Join requests are visible to requester and trip admins"
  on public.trip_join_requests for select to authenticated
  using (user_id = (select auth.uid()) or public.is_trip_admin(trip_id));

create policy "Stops are visible to trip members"
  on public.trip_stops for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "Expenses are visible to trip members"
  on public.trip_expenses for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "Splits are visible to trip members"
  on public.trip_expense_splits for select to authenticated
  using (
    exists (
      select 1 from public.trip_expenses expense
      where expense.id = expense_id and public.is_trip_member(expense.trip_id)
    )
  );

grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant select on public.trips, public.trip_members, public.trip_join_requests,
  public.trip_stops, public.trip_expenses, public.trip_expense_splits to authenticated;
revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;
revoke all on function public.is_trip_member(uuid) from public, anon, authenticated;
revoke all on function public.is_trip_admin(uuid) from public, anon, authenticated;
revoke all on function public.can_view_profile(uuid) from public, anon, authenticated;
revoke all on function public.create_trip(text, date, date) from public, anon, authenticated;
revoke all on function public.request_to_join(text) from public, anon, authenticated;
revoke all on function public.review_join_request(uuid, boolean) from public, anon, authenticated;
revoke all on function public.add_trip_stop(uuid, text, text, text, text, text, text, double precision, double precision) from public, anon, authenticated;
revoke all on function public.create_trip_expense(uuid, text, bigint, uuid, date, text, jsonb) from public, anon, authenticated;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.is_trip_admin(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
grant execute on function public.create_trip(text, date, date) to authenticated;
grant execute on function public.request_to_join(text) to authenticated;
grant execute on function public.review_join_request(uuid, boolean) to authenticated;
grant execute on function public.add_trip_stop(uuid, text, text, text, text, text, text, double precision, double precision) to authenticated;
grant execute on function public.create_trip_expense(uuid, text, bigint, uuid, date, text, jsonb) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_members') then
      alter publication supabase_realtime add table public.trip_members;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_join_requests') then
      alter publication supabase_realtime add table public.trip_join_requests;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_stops') then
      alter publication supabase_realtime add table public.trip_stops;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_expenses') then
      alter publication supabase_realtime add table public.trip_expenses;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_expense_splits') then
      alter publication supabase_realtime add table public.trip_expense_splits;
    end if;
  end if;
end;
$$;
