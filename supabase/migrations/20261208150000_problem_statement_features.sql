alter table public.trips
  add column origin text not null default '',
  add column destination text not null default '',
  add column currency text not null default 'INR',
  add column status text not null default 'active',
  add column closed_at timestamptz,
  add constraint trips_origin_length check (length(trim(origin)) <= 100),
  add constraint trips_destination_length check (length(trim(destination)) <= 100),
  add constraint trips_currency_code check (currency ~ '^[A-Z]{3}$'),
  add constraint trips_status_valid check (status in ('active', 'closed')),
  add constraint trips_closed_at_consistent check ((status = 'active' and closed_at is null) or (status = 'closed' and closed_at is not null));

alter table public.trip_stops
  add column kind text not null default 'intermediate',
  add column arrival_at timestamptz,
  add column departure_at timestamptz,
  add column stay_duration text not null default '',
  add column travel_mode text not null default 'car_cab',
  add constraint trip_stops_kind_valid check (kind in ('origin', 'intermediate', 'destination')),
  add constraint trip_stops_travel_mode_valid check (
    (kind = 'origin' and travel_mode = '') or
    (kind <> 'origin' and travel_mode in ('car_cab', 'bus', 'train', 'flight', 'bike', 'walking', 'other'))
  ),
  add constraint trip_stops_time_range_valid check (arrival_at is null or departure_at is null or departure_at >= arrival_at);

create unique index trip_stops_one_origin on public.trip_stops (trip_id) where kind = 'origin';
create unique index trip_stops_one_destination on public.trip_stops (trip_id) where kind = 'destination';

with ordered_stops as (
  select trip_id,
         count(*) as stop_count,
         (array_agg(id order by position))[1] as first_id,
         (array_agg(id order by position desc))[1] as last_id,
         (array_agg(city order by position))[1] as first_city,
         (array_agg(city order by position desc))[1] as last_city
  from public.trip_stops
  group by trip_id
)
update public.trips trip
set origin = case when trip.origin = '' then ordered_stops.first_city else trip.origin end,
    destination = case when trip.destination = '' then ordered_stops.last_city else trip.destination end
from ordered_stops
where trip.id = ordered_stops.trip_id;

with ordered_stops as (
  select trip_id,
         count(*) as stop_count,
         (array_agg(id order by position))[1] as first_id,
         (array_agg(id order by position desc))[1] as last_id
  from public.trip_stops
  group by trip_id
)
update public.trip_stops stop
set kind = 'origin', travel_mode = '', transport = ''
from ordered_stops
where ordered_stops.stop_count > 1 and stop.id = ordered_stops.first_id;

with ordered_stops as (
  select trip_id,
         count(*) as stop_count,
         (array_agg(id order by position desc))[1] as last_id
  from public.trip_stops
  group by trip_id
)
update public.trip_stops stop
set kind = 'destination'
from ordered_stops
where ordered_stops.stop_count > 1 and stop.id = ordered_stops.last_id;

with single_stops as (
  select (array_agg(id))[1] as id, trip_id, min(city) as city
  from public.trip_stops
  group by trip_id
  having count(*) = 1
)
update public.trip_stops stop
set position = 1, kind = 'destination'
from single_stops
where stop.id = single_stops.id;

insert into public.trip_stops (trip_id, position, kind, city, travel_mode)
select trip_id, 0, 'origin', city, '' from (
  select trip_id, min(city) as city
  from public.trip_stops
  group by trip_id
  having count(*) = 1 and bool_or(kind = 'destination')
) single_stops;

alter table public.trip_expenses
  add column is_fixed boolean not null default false,
  add column split_type text not null default 'equal',
  add constraint trip_expenses_split_type_valid check (split_type in ('equal', 'exact'));

update public.trip_stops
set travel_mode = case lower(transport)
  when 'train' then 'train'
  when 'bus' then 'bus'
  when 'flight' then 'flight'
  when 'walking' then 'walking'
  when 'bike' then 'bike'
  when 'two-wheeler' then 'bike'
  else 'car_cab'
end
where kind <> 'origin';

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
      and (active_until is null or active_until >= current_date)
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
    where trip_id = target_trip_id and user_id = (select auth.uid())
      and role = 'admin' and (active_until is null or active_until >= current_date)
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
      and (mine.active_until is null or mine.active_until >= current_date)
      and (theirs.active_until is null or theirs.active_until >= current_date)
  ) or exists (
    select 1
    from public.trip_join_requests request
    where request.user_id = target_user_id
      and request.status = 'pending'
      and public.is_trip_admin(request.trip_id)
  );
$$;

drop function if exists public.create_trip(text, date, date);
create or replace function public.create_trip(
  p_name text,
  p_origin text,
  p_destination text,
  p_starts_on date,
  p_ends_on date,
  p_currency text
)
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
  if p_origin is null or length(trim(p_origin)) not between 1 and 100
     or p_destination is null or length(trim(p_destination)) not between 1 and 100 then
    raise exception 'TRIP_ENDPOINTS_INVALID';
  end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'TRIP_DATES_INVALID';
  end if;
  if p_currency is null or upper(p_currency) !~ '^[A-Z]{3}$' then
    raise exception 'TRIP_CURRENCY_INVALID';
  end if;

  loop
    new_join_code := upper(encode(extensions.gen_random_bytes(5), 'hex'));
    exit when not exists (select 1 from public.trips where join_code = new_join_code);
  end loop;

  insert into public.trips (name, origin, destination, starts_on, ends_on, currency, join_code, created_by)
  values (trim(p_name), trim(p_origin), trim(p_destination), p_starts_on, p_ends_on, upper(p_currency), new_join_code, auth.uid())
  returning id into new_trip_id;

  insert into public.trip_members (trip_id, user_id, role, active_from)
  values (new_trip_id, auth.uid(), 'admin', p_starts_on);

  insert into public.trip_stops (trip_id, position, kind, city, travel_mode)
  values
    (new_trip_id, 0, 'origin', trim(p_origin), ''),
    (new_trip_id, 1, 'destination', trim(p_destination), 'car_cab');

  return new_trip_id;
end;
$$;

create or replace function public.update_trip_settings(
  p_trip_id uuid,
  p_name text,
  p_origin text,
  p_destination text,
  p_starts_on date,
  p_ends_on date,
  p_currency text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  origin_stop_id uuid;
  destination_stop_id uuid;
  next_position integer;
begin
  perform 1 from public.trips where id = p_trip_id for update;
  if not found or not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if (select status from public.trips where id = p_trip_id) <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'TRIP_NAME_INVALID';
  end if;
  if p_origin is null or length(trim(p_origin)) not between 1 and 100
     or p_destination is null or length(trim(p_destination)) not between 1 and 100 then
    raise exception 'TRIP_ENDPOINTS_INVALID';
  end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'TRIP_DATES_INVALID';
  end if;
  if p_currency is null or upper(p_currency) !~ '^[A-Z]{3}$' then
    raise exception 'TRIP_CURRENCY_INVALID';
  end if;

  update public.trips
  set name = trim(p_name), origin = trim(p_origin), destination = trim(p_destination),
      starts_on = p_starts_on, ends_on = p_ends_on, currency = upper(p_currency)
  where id = p_trip_id;

  select id into origin_stop_id from public.trip_stops where trip_id = p_trip_id and kind = 'origin';
  if origin_stop_id is null then
    update public.trip_stops set position = position + 1000000 where trip_id = p_trip_id;
    update public.trip_stops set position = position - 999999 where trip_id = p_trip_id and position >= 1000000;
    insert into public.trip_stops (trip_id, position, kind, city, travel_mode)
    values (p_trip_id, 0, 'origin', trim(p_origin), '') returning id into origin_stop_id;
  else
    update public.trip_stops set city = trim(p_origin) where id = origin_stop_id;
  end if;

  select id into destination_stop_id from public.trip_stops where trip_id = p_trip_id and kind = 'destination';
  if destination_stop_id is null then
    select coalesce(max(position), -1) + 1 into next_position from public.trip_stops where trip_id = p_trip_id;
    insert into public.trip_stops (trip_id, position, kind, city, travel_mode)
    values (p_trip_id, next_position, 'destination', trim(p_destination), 'car_cab');
  else
    update public.trip_stops set city = trim(p_destination) where id = destination_stop_id;
  end if;
end;
$$;

create or replace function public.set_trip_member_active_until(
  p_trip_id uuid,
  p_user_id uuid,
  p_active_until date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_active_from date;
begin
  perform 1 from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'TRIP_NOT_FOUND';
  end if;
  select role, active_from into target_role, target_active_from
  from public.trip_members where trip_id = p_trip_id and user_id = p_user_id for update;
  if target_role is null then
    raise exception 'TRIP_MEMBER_NOT_FOUND';
  end if;
  if auth.uid() <> p_user_id and not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if p_active_until is not null and p_active_until < target_active_from then
    raise exception 'MEMBER_ACTIVE_DATE_INVALID';
  end if;
  if target_role = 'admin' and p_active_until < current_date
     and (select count(*) from public.trip_members
          where trip_id = p_trip_id and role = 'admin'
            and (active_until is null or active_until >= current_date)) <= 1 then
    raise exception 'LAST_TRIP_ADMIN_CANNOT_LEAVE';
  end if;

  update public.trip_members set active_until = p_active_until
  where trip_id = p_trip_id and user_id = p_user_id;
end;
$$;

create or replace function public.close_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.trips where id = p_trip_id for update;
  if not found or not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  update public.trips set status = 'closed', closed_at = now()
  where id = p_trip_id and status = 'active';
  if not found then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
end;
$$;

drop function if exists public.add_trip_stop(uuid, text, text, text, text, text, text, double precision, double precision);
create or replace function public.add_trip_stop(
  p_trip_id uuid,
  p_before_stop_id uuid,
  p_city text,
  p_detail text,
  p_arrival_at timestamptz,
  p_departure_at timestamptz,
  p_stay_duration text,
  p_travel_mode text,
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
  insert_position integer;
  target_status text;
begin
  select status into target_status from public.trips where id = p_trip_id for update;
  if target_status is null or not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if target_status <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
  if p_city is null or length(trim(p_city)) not between 1 and 100 then
    raise exception 'STOP_CITY_INVALID';
  end if;
  if p_travel_mode not in ('car_cab', 'bus', 'train', 'flight', 'bike', 'walking', 'other') then
    raise exception 'STOP_TRAVEL_MODE_INVALID';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180)) then
    raise exception 'STOP_COORDINATES_INVALID';
  end if;
  if p_arrival_at is not null and p_departure_at is not null and p_departure_at < p_arrival_at then
    raise exception 'STOP_TIME_RANGE_INVALID';
  end if;

  if p_before_stop_id is null then
    select position into insert_position from public.trip_stops where trip_id = p_trip_id and kind = 'destination';
    if insert_position is null then
      select coalesce(max(position), -1) + 1 into insert_position from public.trip_stops where trip_id = p_trip_id;
    end if;
  else
    select position into insert_position from public.trip_stops
    where id = p_before_stop_id and trip_id = p_trip_id;
    if insert_position is null then
      raise exception 'STOP_NOT_FOUND';
    end if;
  end if;

  if exists (select 1 from public.trip_stops where trip_id = p_trip_id and position = insert_position and kind = 'origin') then
    raise exception 'CANNOT_INSERT_BEFORE_ORIGIN';
  end if;

  update public.trip_stops set position = position + 1000000
  where trip_id = p_trip_id and position >= insert_position;
  update public.trip_stops set position = position - 999999
  where trip_id = p_trip_id and position >= 1000000 + insert_position;

  insert into public.trip_stops (
    trip_id, position, kind, city, detail, visit_date, transport, duration, icon,
    arrival_at, departure_at, stay_duration, travel_mode, latitude, longitude
  )
  values (
    p_trip_id, insert_position, 'intermediate', trim(p_city), coalesce(p_detail, ''),
    coalesce(to_char(p_arrival_at at time zone 'UTC', 'YYYY-MM-DD'), ''), p_travel_mode,
    coalesce(p_stay_duration, ''), '📍', p_arrival_at, p_departure_at,
    coalesce(p_stay_duration, ''), p_travel_mode, p_latitude, p_longitude
  )
  returning id into stop_id;

  return stop_id;
end;
$$;

create or replace function public.update_trip_stop(
  p_stop_id uuid,
  p_city text,
  p_detail text,
  p_arrival_at timestamptz,
  p_departure_at timestamptz,
  p_stay_duration text,
  p_travel_mode text,
  p_latitude double precision,
  p_longitude double precision
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_trip_id uuid;
  stop_kind text;
begin
  select trip_id, kind into target_trip_id, stop_kind from public.trip_stops where id = p_stop_id;
  if target_trip_id is null then
    raise exception 'STOP_NOT_FOUND';
  end if;
  perform 1 from public.trips where id = target_trip_id for update;
  if not public.is_trip_admin(target_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if (select status from public.trips where id = target_trip_id) <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
  if p_city is null or length(trim(p_city)) not between 1 and 100 then
    raise exception 'STOP_CITY_INVALID';
  end if;
  if (stop_kind = 'origin' and coalesce(p_travel_mode, '') <> '') or
     (stop_kind <> 'origin' and p_travel_mode not in ('car_cab', 'bus', 'train', 'flight', 'bike', 'walking', 'other')) then
    raise exception 'STOP_TRAVEL_MODE_INVALID';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180)) then
    raise exception 'STOP_COORDINATES_INVALID';
  end if;
  if p_arrival_at is not null and p_departure_at is not null and p_departure_at < p_arrival_at then
    raise exception 'STOP_TIME_RANGE_INVALID';
  end if;

  update public.trip_stops
  set city = trim(p_city), detail = coalesce(p_detail, ''),
      visit_date = coalesce(to_char(p_arrival_at at time zone 'UTC', 'YYYY-MM-DD'), visit_date),
      transport = coalesce(p_travel_mode, ''), duration = coalesce(p_stay_duration, ''),
      arrival_at = p_arrival_at, departure_at = p_departure_at,
      stay_duration = coalesce(p_stay_duration, ''), travel_mode = coalesce(p_travel_mode, ''),
      latitude = p_latitude, longitude = p_longitude
  where id = p_stop_id;

  if stop_kind = 'origin' then
    update public.trips set origin = trim(p_city) where id = target_trip_id;
  elsif stop_kind = 'destination' then
    update public.trips set destination = trim(p_city) where id = target_trip_id;
  end if;
end;
$$;

create or replace function public.delete_trip_stop(p_stop_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_trip_id uuid;
  old_position integer;
  stop_kind text;
begin
  select trip_id, position, kind into target_trip_id, old_position, stop_kind
  from public.trip_stops where id = p_stop_id;
  if target_trip_id is null then
    raise exception 'STOP_NOT_FOUND';
  end if;
  perform 1 from public.trips where id = target_trip_id for update;
  if not public.is_trip_admin(target_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if (select status from public.trips where id = target_trip_id) <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
  if stop_kind <> 'intermediate' then
    raise exception 'TRIP_ENDPOINT_CANNOT_BE_REMOVED';
  end if;

  delete from public.trip_stops where id = p_stop_id;
  update public.trip_stops set position = position + 1000000
  where trip_id = target_trip_id and position > old_position;
  update public.trip_stops set position = position - 1000001
  where trip_id = target_trip_id and position >= 1000000 + old_position + 1;
end;
$$;

create or replace function public.reorder_trip_stops(p_trip_id uuid, p_stop_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_count integer;
  matched_count integer;
  distinct_requested_count integer;
  index_value integer;
  first_kind text;
  last_kind text;
begin
  perform 1 from public.trips where id = p_trip_id for update;
  if not found or not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if (select status from public.trips where id = p_trip_id) <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
  select count(*) into expected_count from public.trip_stops where trip_id = p_trip_id;
  select count(*), count(distinct requested.id)
  into matched_count, distinct_requested_count
  from unnest(coalesce(p_stop_ids, array[]::uuid[])) requested(id)
  join public.trip_stops stop on stop.id = requested.id and stop.trip_id = p_trip_id;
  if coalesce(array_length(p_stop_ids, 1), 0) <> expected_count
     or matched_count <> expected_count or distinct_requested_count <> expected_count then
    raise exception 'STOP_ORDER_MUST_INCLUDE_EACH_STOP_ONCE';
  end if;
  if expected_count > 0 then
    select kind into first_kind from public.trip_stops where id = p_stop_ids[1];
    select kind into last_kind from public.trip_stops where id = p_stop_ids[expected_count];
    if exists (select 1 from public.trip_stops where trip_id = p_trip_id and kind = 'origin') and first_kind <> 'origin' then
      raise exception 'ORIGIN_MUST_REMAIN_FIRST';
    end if;
    if exists (select 1 from public.trip_stops where trip_id = p_trip_id and kind = 'destination') and last_kind <> 'destination' then
      raise exception 'DESTINATION_MUST_REMAIN_LAST';
    end if;
  end if;

  update public.trip_stops set position = position + 1000000 where trip_id = p_trip_id;
  for index_value in 1..expected_count loop
    update public.trip_stops set position = index_value - 1 where id = p_stop_ids[index_value] and trip_id = p_trip_id;
  end loop;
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
  select id into target_trip_id from public.trips
  where join_code = upper(trim(p_join_code)) and status = 'active'
  for update;
  if target_trip_id is null then
    raise exception 'GROUP_CODE_NOT_FOUND_OR_TRIP_CLOSED';
  end if;
  if exists (
    select 1 from public.trip_members
    where trip_id = target_trip_id and user_id = auth.uid()
      and (active_until is null or active_until >= current_date)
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
    select id into request_id from public.trip_join_requests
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
  target_trip_id uuid;
  trip_start date;
begin
  select trip_id into target_trip_id from public.trip_join_requests where id = p_request_id;
  if target_trip_id is null then
    raise exception 'JOIN_REQUEST_NOT_FOUND_OR_FORBIDDEN';
  end if;
  perform 1 from public.trips where id = target_trip_id for update;
  if not found then
    raise exception 'JOIN_REQUEST_NOT_FOUND_OR_FORBIDDEN';
  end if;
  select * into request_row from public.trip_join_requests where id = p_request_id for update;
  if request_row.id is null or request_row.trip_id <> target_trip_id or not public.is_trip_admin(target_trip_id) then
    raise exception 'JOIN_REQUEST_NOT_FOUND_OR_FORBIDDEN';
  end if;
  if request_row.status <> 'pending' then
    raise exception 'JOIN_REQUEST_ALREADY_REVIEWED';
  end if;
  if request_row.user_id = auth.uid() then
    raise exception 'CANNOT_APPROVE_OWN_REQUEST';
  end if;
  if (select status from public.trips where id = request_row.trip_id) <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;

  if p_approve then
    select starts_on into trip_start from public.trips where id = request_row.trip_id;
    insert into public.trip_members (trip_id, user_id, role, active_from)
    values (request_row.trip_id, request_row.user_id, 'member', greatest(current_date, trip_start))
    on conflict (trip_id, user_id) do update
      set active_from = greatest(current_date, excluded.active_from), active_until = null
      where trip_members.active_until < current_date;
  end if;

  update public.trip_join_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_request_id;
end;
$$;

drop function if exists public.create_trip_expense(uuid, text, bigint, uuid, date, text, jsonb);
create or replace function public.create_trip_expense(
  p_trip_id uuid,
  p_title text,
  p_amount_minor bigint,
  p_paid_by_user_id uuid,
  p_spent_on date,
  p_category text,
  p_splits jsonb,
  p_is_fixed boolean,
  p_split_type text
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
  minimum_share bigint;
  maximum_share bigint;
  trip_start date;
  trip_end date;
  trip_status text;
begin
  select starts_on, ends_on, status into trip_start, trip_end, trip_status
  from public.trips where id = p_trip_id for update;
  if trip_start is null or not public.is_trip_member(p_trip_id) then
    raise exception 'TRIP_MEMBERSHIP_REQUIRED';
  end if;
  if trip_status <> 'active' then
    raise exception 'TRIP_ALREADY_CLOSED';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 9007199254740991 then
    raise exception 'EXPENSE_AMOUNT_INVALID';
  end if;
  if p_title is null or length(trim(p_title)) not between 1 and 120 then
    raise exception 'EXPENSE_TITLE_INVALID';
  end if;
  if p_category is null or p_category not in ('Stay', 'Food', 'Transport', 'Activities', 'Shopping', 'Other') then
    raise exception 'EXPENSE_CATEGORY_INVALID';
  end if;
  if p_split_type is null or p_split_type not in ('equal', 'exact') then
    raise exception 'EXPENSE_SPLIT_TYPE_INVALID';
  end if;
  if p_spent_on is null or p_spent_on < trip_start or p_spent_on > trip_end then
    raise exception 'EXPENSE_DATE_OUTSIDE_TRIP';
  end if;
  if not exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_paid_by_user_id
      and active_from <= p_spent_on and (active_until is null or active_until >= p_spent_on)
  ) and not public.is_trip_admin(p_trip_id) then
    raise exception 'EXPENSE_PAYER_NOT_ELIGIBLE';
  end if;
  if p_splits is null or jsonb_typeof(p_splits) <> 'array' then
    raise exception 'EXPENSE_SPLITS_INVALID';
  end if;
  if jsonb_array_length(p_splits) = 0 then
    raise exception 'EXPENSE_SPLITS_INVALID';
  end if;

  select coalesce(sum(split.share_minor), 0), count(*), count(distinct split.user_id),
         min(split.share_minor), max(split.share_minor)
  into splits_total, split_count, distinct_split_count, minimum_share, maximum_share
  from jsonb_to_recordset(p_splits) as split(user_id uuid, share_minor bigint);
  if split_count <> distinct_split_count or splits_total <> p_amount_minor then
    raise exception 'EXPENSE_SPLITS_DO_NOT_MATCH';
  end if;
  if p_split_type = 'equal' and maximum_share - minimum_share > 1 then
    raise exception 'EQUAL_EXPENSE_SPLITS_MUST_DIFFER_BY_AT_MOST_ONE_PAISE';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_splits) as split(user_id uuid, share_minor bigint)
    where split.user_id is null or split.share_minor is null or split.share_minor < 0 or split.share_minor > 9007199254740991
      or not exists (
        select 1 from public.trip_members member
        where member.trip_id = p_trip_id and member.user_id = split.user_id
          and member.active_from <= p_spent_on
          and (member.active_until is null or member.active_until >= p_spent_on)
      ) and not public.is_trip_admin(p_trip_id)
  ) then
    raise exception 'EXPENSE_SPLIT_MEMBER_NOT_ELIGIBLE';
  end if;

  insert into public.trip_expenses (
    trip_id, title, amount_minor, paid_by_user_id, spent_on, category, is_fixed, split_type
  )
  values (p_trip_id, trim(p_title), p_amount_minor, p_paid_by_user_id, p_spent_on, p_category, coalesce(p_is_fixed, false), p_split_type)
  returning id into expense_id;
  insert into public.trip_expense_splits (expense_id, user_id, share_minor)
  select expense_id, split.user_id, split.share_minor
  from jsonb_to_recordset(p_splits) as split(user_id uuid, share_minor bigint);
  return expense_id;
end;
$$;

revoke all on function public.create_trip(text, text, text, date, date, text) from public, anon, authenticated;
revoke all on function public.update_trip_settings(uuid, text, text, text, date, date, text) from public, anon, authenticated;
revoke all on function public.set_trip_member_active_until(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.close_trip(uuid) from public, anon, authenticated;
revoke all on function public.add_trip_stop(uuid, uuid, text, text, timestamptz, timestamptz, text, text, double precision, double precision) from public, anon, authenticated;
revoke all on function public.update_trip_stop(uuid, text, text, timestamptz, timestamptz, text, text, double precision, double precision) from public, anon, authenticated;
revoke all on function public.delete_trip_stop(uuid) from public, anon, authenticated;
revoke all on function public.reorder_trip_stops(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.create_trip_expense(uuid, text, bigint, uuid, date, text, jsonb, boolean, text) from public, anon, authenticated;
revoke all on function public.request_to_join(text) from public, anon, authenticated;
revoke all on function public.review_join_request(uuid, boolean) from public, anon, authenticated;

grant execute on function public.create_trip(text, text, text, date, date, text) to authenticated;
grant execute on function public.update_trip_settings(uuid, text, text, text, date, date, text) to authenticated;
grant execute on function public.set_trip_member_active_until(uuid, uuid, date) to authenticated;
grant execute on function public.close_trip(uuid) to authenticated;
grant execute on function public.add_trip_stop(uuid, uuid, text, text, timestamptz, timestamptz, text, text, double precision, double precision) to authenticated;
grant execute on function public.update_trip_stop(uuid, text, text, timestamptz, timestamptz, text, text, double precision, double precision) to authenticated;
grant execute on function public.delete_trip_stop(uuid) to authenticated;
grant execute on function public.reorder_trip_stops(uuid, uuid[]) to authenticated;
grant execute on function public.create_trip_expense(uuid, text, bigint, uuid, date, text, jsonb, boolean, text) to authenticated;
grant execute on function public.request_to_join(text) to authenticated;
grant execute on function public.review_join_request(uuid, boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trips'
     ) then
    alter publication supabase_realtime add table public.trips;
  end if;
end;
$$;
