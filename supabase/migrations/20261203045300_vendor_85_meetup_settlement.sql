-- Track the operator's separate meetup settlement without changing the 15% UTR verification flow.
alter table public.agency_package_bookings
  add column if not exists vendor_balance_status text not null default 'pending_meetup'
    check (vendor_balance_status in ('pending_meetup','received')),
  add column if not exists vendor_balance_method_note text
    check (vendor_balance_method_note is null or char_length(vendor_balance_method_note) <= 80),
  add column if not exists vendor_balance_received_by uuid references auth.users(id) on delete set null,
  add column if not exists vendor_balance_received_at timestamptz;

comment on column public.agency_package_bookings.vendor_balance_status is
  'Operator-reported receipt of the remaining vendor balance at pickup or meetup; separate from TourSetu platform-token verification.';

-- Agencies can read only their own manual-UPI settlement rows. Writes are restricted
-- to a private RPC that independently checks auth.uid(), ownership and token verification.
drop policy if exists agency_package_booking_agency_read on public.agency_package_bookings;
create policy agency_package_booking_agency_read
  on public.agency_package_bookings for select to authenticated
  using (agency_id = (select auth.uid()));

create or replace function private.mark_vendor_balance_received_internal(
  p_booking_id uuid,
  p_method_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := (select auth.uid());
  v_rows integer;
begin
  if v_agency is null then
    raise exception 'Please sign in as the assigned tour operator';
  end if;
  if p_method_note is not null and char_length(trim(p_method_note)) > 80 then
    raise exception 'Payment method note must be 80 characters or fewer';
  end if;

  update public.agency_package_bookings
  set vendor_balance_status = 'received',
      vendor_balance_method_note = nullif(trim(p_method_note),''),
      vendor_balance_received_by = v_agency,
      vendor_balance_received_at = now(),
      updated_at = now()
  where id = p_booking_id
    and agency_id = v_agency
    and payment_status = 'confirmed'
    and vendor_balance_status = 'pending_meetup';

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'Booking not found, token is not verified, or meetup payment was already confirmed';
  end if;
  return true;
end;
$$;

revoke all on function private.mark_vendor_balance_received_internal(uuid,text) from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function public.mark_vendor_balance_received(
  p_booking_id uuid,
  p_method_note text default null
)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select private.mark_vendor_balance_received_internal(p_booking_id,p_method_note);
$$;

revoke all on function public.mark_vendor_balance_received(uuid,text) from public, anon;
grant execute on function public.mark_vendor_balance_received(uuid,text) to authenticated;
