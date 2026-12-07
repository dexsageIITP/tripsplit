create or replace function public.record_received_trip_payment(
  p_trip_id uuid,
  p_payer_user_id uuid,
  p_amount_minor bigint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 9007199254740991 then
    raise exception 'PAYMENT_AMOUNT_INVALID';
  end if;
  if p_payer_user_id is null or p_payer_user_id = auth.uid() then
    raise exception 'PAYMENT_PAYER_INVALID';
  end if;
  if not public.is_trip_member(p_trip_id) then
    raise exception 'TRIP_MEMBERSHIP_REQUIRED';
  end if;
  if not exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_payer_user_id
  ) then
    raise exception 'PAYMENT_PAYER_NOT_MEMBER';
  end if;

  select id into payment_id
  from public.trip_payments
  where trip_id = p_trip_id
    and payer_user_id = p_payer_user_id
    and payee_user_id = auth.uid()
    and status = 'pending'
  for update;

  if payment_id is not null then
    update public.trip_payments
    set status = 'confirmed', responded_at = now()
    where id = payment_id;
    return payment_id;
  end if;

  insert into public.trip_payments (
    trip_id, payer_user_id, payee_user_id, amount_minor, status, responded_at
  )
  values (
    p_trip_id, p_payer_user_id, auth.uid(), p_amount_minor, 'confirmed', now()
  )
  returning id into payment_id;

  return payment_id;
end;
$$;

revoke all on function public.record_received_trip_payment(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.record_received_trip_payment(uuid, uuid, bigint) to authenticated;
