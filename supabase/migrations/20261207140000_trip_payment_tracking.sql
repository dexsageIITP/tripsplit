create table public.trip_payments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  payer_user_id uuid not null references auth.users (id) on delete cascade,
  payee_user_id uuid not null references auth.users (id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 9007199254740991),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (payer_user_id <> payee_user_id)
);

create index trip_payments_trip_created
  on public.trip_payments (trip_id, created_at desc);

create unique index trip_payments_one_pending_per_pair
  on public.trip_payments (trip_id, payer_user_id, payee_user_id)
  where status = 'pending';

create or replace function public.create_trip_payment(
  p_trip_id uuid,
  p_payee_user_id uuid,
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
  if p_payee_user_id is null or p_payee_user_id = auth.uid() then
    raise exception 'PAYMENT_PAYEE_INVALID';
  end if;
  if not public.is_trip_member(p_trip_id) then
    raise exception 'TRIP_MEMBERSHIP_REQUIRED';
  end if;
  if not exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_payee_user_id
  ) then
    raise exception 'PAYMENT_PAYEE_NOT_MEMBER';
  end if;

  insert into public.trip_payments (trip_id, payer_user_id, payee_user_id, amount_minor)
  values (p_trip_id, auth.uid(), p_payee_user_id, p_amount_minor)
  returning id into payment_id;

  return payment_id;
exception
  when unique_violation then
    raise exception 'PAYMENT_CONFIRMATION_PENDING';
end;
$$;

create or replace function public.respond_to_trip_payment(
  p_payment_id uuid,
  p_confirm boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_row public.trip_payments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED';
  end if;

  select * into payment_row
  from public.trip_payments
  where id = p_payment_id
  for update;

  if payment_row.id is null or payment_row.payee_user_id <> auth.uid() then
    raise exception 'PAYMENT_PAYEE_REQUIRED';
  end if;
  if not public.is_trip_member(payment_row.trip_id) then
    raise exception 'TRIP_MEMBERSHIP_REQUIRED';
  end if;
  if p_confirm is null then
    raise exception 'PAYMENT_CONFIRMATION_INVALID';
  end if;
  if payment_row.status <> 'pending' then
    raise exception 'PAYMENT_ALREADY_REVIEWED';
  end if;

  update public.trip_payments
  set status = case when p_confirm then 'confirmed' else 'declined' end,
      responded_at = now()
  where id = p_payment_id;
end;
$$;

alter table public.trip_payments enable row level security;

create policy "Trip members can view payment records"
  on public.trip_payments for select to authenticated
  using (public.is_trip_member(trip_id));

grant select on public.trip_payments to authenticated;
revoke insert, update, delete on public.trip_payments from public, anon, authenticated;
revoke all on function public.create_trip_payment(uuid, uuid, bigint) from public, anon, authenticated;
revoke all on function public.respond_to_trip_payment(uuid, boolean) from public, anon, authenticated;
grant execute on function public.create_trip_payment(uuid, uuid, bigint) to authenticated;
grant execute on function public.respond_to_trip_payment(uuid, boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'trip_payments'
     ) then
    alter publication supabase_realtime add table public.trip_payments;
  end if;
end;
$$;
