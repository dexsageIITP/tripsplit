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
  target_left_at timestamptz;
begin
  perform 1 from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'TRIP_NOT_FOUND';
  end if;
  select role, active_from, left_at
    into target_role, target_active_from, target_left_at
  from public.trip_members
  where trip_id = p_trip_id and user_id = p_user_id
  for update;
  if target_role is null then
    raise exception 'TRIP_MEMBER_NOT_FOUND';
  end if;
  if auth.uid() <> p_user_id and not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;
  if auth.uid() = p_user_id and not public.is_trip_member(p_trip_id) then
    raise exception 'TRIP_MEMBERSHIP_REQUIRED';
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
      left_at = case
        when p_active_until is null or p_active_until >= current_date then null
        else target_left_at
      end
  where trip_id = p_trip_id and user_id = p_user_id;
end;
$$;
