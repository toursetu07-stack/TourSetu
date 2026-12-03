-- Record operator-side receipt of the vendor meetup balance without changing
-- the existing 15% UTR verification workflow.
alter table public.agency_package_bookings
  add column if not exists vendor_balance_status text not null default 'pending_meetup',
  add column if not exists vendor_balance_method_note text,
  add column if not exists vendor_balance_received_at timestamptz,
  add column if not exists vendor_balance_received_by uuid references auth.users(id);

alter table public.agency_package_bookings
  drop constraint if exists agency_package_bookings_vendor_balance_status_check,
  add constraint agency_package_bookings_vendor_balance_status_check
    check (vendor_balance_status in ('pending_meetup','received')),
  drop constraint if exists agency_package_bookings_vendor_balance_receipt_check,
  add constraint agency_package_bookings_vendor_balance_receipt_check
    check (
      (vendor_balance_status = 'pending_meetup'
        and vendor_balance_received_at is null
        and vendor_balance_received_by is null)
      or
      (vendor_balance_status = 'received'
        and vendor_balance_received_at is not null
        and vendor_balance_received_by is not null)
    ),
  drop constraint if exists agency_package_bookings_vendor_balance_note_check,
  add constraint agency_package_bookings_vendor_balance_note_check
    check (vendor_balance_method_note is null or char_length(vendor_balance_method_note) <= 120);

create policy agency_package_booking_read_agency_or_admin
  on public.agency_package_bookings
  for select
  to authenticated
  using (agency_id = (select auth.uid()) or public.is_toursetu_admin());

create or replace function private.mark_agency_vendor_balance_received_internal(
  p_booking_id uuid,
  p_method_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.agency_package_bookings%rowtype;
  v_note text := nullif(trim(coalesce(p_method_note,'')), '');
  v_amount numeric(12,2);
begin
  if v_actor is null then
    raise exception 'Please sign in before confirming meetup payment';
  end if;
  if v_note is not null and char_length(v_note) > 120 then
    raise exception 'Payment method note must be 120 characters or fewer';
  end if;

  select b.* into v_booking
  from public.agency_package_bookings b
  where b.id = p_booking_id
  for update;

  if not found or v_booking.agency_id <> v_actor then
    raise exception 'Booking not found for this agency account';
  end if;
  if v_booking.payment_status <> 'confirmed' then
    raise exception 'The 15 percent platform token must be verified before confirming the vendor balance';
  end if;
  if v_booking.vendor_balance_status <> 'pending_meetup' then
    raise exception 'Vendor meetup payment has already been marked received';
  end if;

  v_amount := coalesce(v_booking.vendor_balance_amount, v_booking.vendor_base_price);

  update public.agency_package_bookings
  set vendor_balance_status = 'received',
      vendor_balance_method_note = v_note,
      vendor_balance_received_at = now(),
      vendor_balance_received_by = v_actor,
      updated_at = now()
  where id = p_booking_id;

  insert into public.toursetu_admin_audit_log
    (actor_user_id, action, entity_type, entity_id, details)
  values (
    v_actor,
    'agency_vendor_meetup_balance_received',
    'agency_package_booking',
    p_booking_id::text,
    jsonb_build_object(
      'agency_id', v_booking.agency_id,
      'legacy_booking_id', v_booking.legacy_booking_id,
      'vendor_balance_amount', v_amount,
      'method_note', v_note,
      'previous_status', v_booking.vendor_balance_status,
      'new_status', 'received'
    )
  );
end;
$$;

revoke all on function private.mark_agency_vendor_balance_received_internal(uuid,text)
  from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.mark_agency_vendor_balance_received_internal(uuid,text)
  to authenticated;

create or replace function public.mark_agency_vendor_balance_received(
  p_booking_id uuid,
  p_method_note text default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.mark_agency_vendor_balance_received_internal(p_booking_id, p_method_note);
$$;

revoke all on function public.mark_agency_vendor_balance_received(uuid,text)
  from public, anon;
grant execute on function public.mark_agency_vendor_balance_received(uuid,text)
  to authenticated;

comment on column public.agency_package_bookings.vendor_balance_status is
  'Agency/operator-reported meetup settlement status; this is a self-attestation, not bank/payment-provider verification.';
comment on column public.agency_package_bookings.vendor_balance_method_note is
  'Optional agency-entered method note such as Cash or Direct UPI.';
