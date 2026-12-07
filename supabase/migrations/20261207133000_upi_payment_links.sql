create table public.profile_upi_ids (
  user_id uuid primary key references auth.users (id) on delete cascade,
  upi_id text not null,
  constraint profile_upi_ids_value_check
    check (
      char_length(upi_id) <= 255
      and upi_id ~ '^[^[:space:]@]+@[^[:space:]@]+$'
    )
);

alter table public.profile_upi_ids enable row level security;

create policy "Users manage their own UPI ID"
  on public.profile_upi_ids for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Trip members can view each other's UPI IDs"
  on public.profile_upi_ids for select to authenticated
  using (
    exists (
      select 1
      from public.trip_members mine
      join public.trip_members theirs on theirs.trip_id = mine.trip_id
      where mine.user_id = (select auth.uid())
        and theirs.user_id = profile_upi_ids.user_id
    )
  );

grant select, insert, update, delete on public.profile_upi_ids to authenticated;

create or replace function public.save_signup_upi_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  signup_upi_id text;
begin
  signup_upi_id := nullif(trim(new.raw_user_meta_data ->> 'upi_id'), '');
  if signup_upi_id is not null then
    insert into public.profile_upi_ids (user_id, upi_id)
    values (new.id, signup_upi_id);
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created_upi_id
  after insert on auth.users
  for each row execute function public.save_signup_upi_id();

revoke all on function public.save_signup_upi_id() from public, anon, authenticated;
