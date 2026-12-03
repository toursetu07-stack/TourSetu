-- Agency Packages only: commission is charged on top of the approved booking's vendor base.
-- Existing global UTR uniqueness, one-open-UTR uniqueness, admin policies and
-- audit trigger remain intact.

alter table public.agency_package_bookings
  drop constraint if exists agency_package_bookings_token_amount_check,
  drop constraint if exists agency_package_bookings_customer_total_check,
  drop constraint if exists agency_package_bookings_vendor_balance_check;

-- For legacy Agency requests, public.bookings.total_price and the ledger's
-- package_total_amount represent the vendor base. Preserve that amount and
-- recompute the upfront commission, customer total and vendor settlement.
update public.agency_package_bookings apb
set vendor_base_price = coalesce(apb.package_total_amount, b.total_price),
    platform_token_rate = 0.1500,
    platform_token_amount = round(coalesce(apb.package_total_amount, b.total_price) * 0.15, 2),
    customer_total_amount = round(coalesce(apb.package_total_amount, b.total_price) * 1.15, 2),
    package_total_amount = coalesce(apb.package_total_amount, b.total_price),
    vendor_balance_amount = coalesce(apb.package_total_amount, b.total_price),
    updated_at = now()
from public.bookings b
where apb.legacy_booking_id = b.id
  and apb.customer_id = b.customer_id
  and apb.agency_id = b.agency_id
  and b.hotel_id is null
  and b.booking_type is distinct from 'taxi'
  and coalesce(apb.package_total_amount, b.total_price) > 0;

alter table public.agency_package_bookings
  add constraint agency_package_bookings_token_amount_check
    check (platform_token_amount = round(vendor_base_price * platform_token_rate, 2)),
  add constraint agency_package_bookings_customer_total_check
    check (customer_total_amount = round(vendor_base_price + platform_token_amount, 2)),
  add constraint agency_package_bookings_vendor_balance_check
    check (vendor_balance_amount is null or vendor_balance_amount = vendor_base_price);

comment on column public.agency_package_bookings.package_total_amount is
  'Legacy Agency request vendor base price before TourSetu commission; null for direct package checkout.';
comment on column public.agency_package_bookings.vendor_balance_amount is
  'Full 100% vendor base price payable directly to the agency on the tour start date.';
comment on column public.agency_package_bookings.platform_token_amount is
  '15% TourSetu platform commission calculated on top of vendor_base_price and payable upfront by manual UPI.';
comment on column public.agency_package_bookings.customer_total_amount is
  'Customer total: vendor_base_price plus the 15% TourSetu platform commission.';

create or replace function private.submit_agency_booking_utr_internal(
  p_booking_id integer,
  p_utr_number text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer uuid := (select auth.uid());
  v_booking public.bookings%rowtype;
  v_manifest public.customer_passenger_manifests%rowtype;
  v_package public.packages%rowtype;
  v_email text;
  v_vendor_phone text;
  v_customer_phone text;
  v_base numeric(12,2);
  v_token numeric(12,2);
  v_total numeric(12,2);
  v_existing uuid;
  v_result uuid;
begin
  if v_customer is null then raise exception 'Please sign in before submitting payment details'; end if;
  if p_utr_number !~ '^[0-9]{12}$' then raise exception 'UTR must contain exactly 12 digits'; end if;

  select b.* into v_booking from public.bookings b
  where b.id=p_booking_id and b.customer_id=v_customer
    and lower(coalesce(b.status,'')) in ('approved','confirmed')
    and b.hotel_id is null and b.booking_type is distinct from 'taxi';
  if not found then raise exception 'Approved Agency booking not found for this account'; end if;
  if coalesce(v_booking.package_id,'') !~ '^[0-9]+$' then
    raise exception 'This booking is not linked to a supported Agency package';
  end if;

  select m.* into v_manifest from public.customer_passenger_manifests m
  where m.booking_id=p_booking_id and m.customer_id=v_customer;
  if not found then raise exception 'Save the passenger manifest before submitting payment details'; end if;

  select p.* into v_package from public.packages p
  where p.id=v_booking.package_id::bigint and p.agency_id=v_booking.agency_id
    and exists (select 1 from public.profiles pr where pr.id=p.agency_id and pr.is_approved=true);
  if not found then raise exception 'This approved Agency package is no longer available'; end if;

  if v_booking.total_price is null or v_booking.total_price<=0 then
    raise exception 'The approved booking has no valid vendor base price';
  end if;
  if v_manifest.total_passengers not between 1 and 50 then raise exception 'Passenger manifest must contain between 1 and 50 guests'; end if;
  if char_length(trim(v_manifest.leader_traveler_name)) not between 2 and 100 then
    raise exception 'Passenger name must contain between 2 and 100 characters for the payment record';
  end if;

  v_customer_phone := regexp_replace(coalesce(v_manifest.whatsapp_mobile_number,''),'[^0-9]','','g');
  if length(v_customer_phone)=12 and left(v_customer_phone,2)='91' then v_customer_phone:=right(v_customer_phone,10); end if;
  if v_customer_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Saved manifest must contain a valid 10-digit Indian WhatsApp number';
  end if;

  select u.email into v_email from auth.users u where u.id=v_customer;
  select pr.phone into v_vendor_phone from public.profiles pr where pr.id=v_package.agency_id;

  v_base:=round(v_booking.total_price,2);
  v_token:=round(v_base*0.15,2);
  v_total:=v_base+v_token;

  select apb.id into v_existing from public.agency_package_bookings apb
  where apb.legacy_booking_id=p_booking_id
    and apb.payment_status in ('pending_verification','confirmed') limit 1;
  if v_existing is not null then raise exception 'A UTR for this booking is already awaiting verification or has been confirmed'; end if;

  insert into public.agency_package_bookings (
    package_id,customer_id,agency_id,package_title,customer_name,customer_email,
    customer_phone,travel_date,guest_count,vendor_base_price,platform_token_rate,
    platform_token_amount,customer_total_amount,package_total_amount,vendor_balance_amount,
    utr_number,vendor_phone_snapshot,legacy_booking_id
  ) values (
    v_package.id,v_customer,v_package.agency_id,
    coalesce(v_package.title,v_package.destination,v_booking.package_title,'Agency tour package'),
    v_manifest.leader_traveler_name,v_email,v_customer_phone,v_booking.travel_date,
    v_manifest.total_passengers,v_base,0.1500,v_token,v_total,v_base,v_base,
    p_utr_number,v_vendor_phone,p_booking_id
  ) returning id into v_result;
  return v_result;
exception when unique_violation then
  raise exception 'This UTR or booking already has an active UTR submission. Check the number and try again.';
end;
$$;

revoke all on function private.submit_agency_booking_utr_internal(integer,text) from public,anon;
grant execute on function private.submit_agency_booking_utr_internal(integer,text) to authenticated;
