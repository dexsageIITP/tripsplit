create or replace function public.delete_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED';
  end if;
  if not public.is_trip_admin(p_trip_id) then
    raise exception 'TRIP_ADMIN_REQUIRED';
  end if;

  delete from public.trips where id = p_trip_id;
  if not found then
    raise exception 'TRIP_NOT_FOUND';
  end if;
end;
$$;

revoke all on function public.delete_trip(uuid) from public, anon, authenticated;
grant execute on function public.delete_trip(uuid) to authenticated;
