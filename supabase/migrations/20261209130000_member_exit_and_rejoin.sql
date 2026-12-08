alter table public.trip_members
  add column if not exists left_at timestamptz,
  add column if not exists last_left_at timestamptz;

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
      and left_at is null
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
      and role = 'admin' and left_at is null
      and (active_until is null or active_until >= current_date)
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
      and mine.left_at is null
      and (mine.active_until is null or mine.active_until >= current_date)
  ) or exists (
    select 1
    from public.trip_join_requests request
    where request.user_id = target_user_id
      and request.status = 'pending'
      and public.is_trip_admin(request.trip_id)
  );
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
          where trip_id = p_trip_id and role = 'admin' and left_at is null
            and (active_until is null or active_until >= current_date)) <= 1 then
    raise exception 'LAST_TRIP_ADMIN_CANNOT_LEAVE';
  end if;

  update public.trip_members
  set active_until = p_active_until,
      left_at = case when p_active_until is null or p_active_until >= current_date then null else left_at end
  where trip_id = p_trip_id and user_id = p_user_id;
end;
$$;

create or replace function public.leave_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_active_from date;
  target_active_until date;
  target_left_at timestamptz;
  target_status text;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED';
  end if;

  select status into target_status from public.trips where id = p_trip_id for update;
  if target_status is null then
    raise exception 'TRIP_NOT_FOUND';
  end if;

  select role, active_from, active_until, left_at
    into target_role, target_active_from, target_active_until, target_left_at
  from public.trip_members
  where trip_id = p_trip_id and user_id = auth.uid()
  for update;
  if target_role is null then
    raise exception 'TRIP_MEMBER_NOT_FOUND';
  end if;
  if target_role <> 'member' then
    raise exception 'ONLY_TRIP_MEMBERS_CAN_LEAVE';
  end if;
  if target_left_at is not null or (target_active_until is not null and target_active_until < current_date) then
    raise exception 'TRIP_MEMBERSHIP_ALREADY_INACTIVE';
  end if;

  update public.trip_members
  set active_until = greatest(current_date, target_active_from),
      left_at = now(),
      last_left_at = now()
  where trip_id = p_trip_id and user_id = auth.uid();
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
      and left_at is null
      and (active_until is null or active_until >= current_date)
  ) then
    raise exception 'ALREADY_A_MEMBER';
  end if;
  insert into public.trip_join_requests (trip_id, user_id)
  values (target_trip_id, auth.uid())
  on conflict (trip_id, user_id) do update
    set status = 'pending', requested_at = now(), reviewed_at = null, reviewed_by = null
    where trip_join_requests.status <> 'pending'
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
      set active_from = greatest(current_date, excluded.active_from),
          active_until = null,
          left_at = null
      where trip_members.left_at is not null or trip_members.active_until < current_date;
  end if;

  update public.trip_join_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_request_id;
end;
$$;

revoke all on function public.leave_trip(uuid) from public, anon, authenticated;
grant execute on function public.leave_trip(uuid) to authenticated;
