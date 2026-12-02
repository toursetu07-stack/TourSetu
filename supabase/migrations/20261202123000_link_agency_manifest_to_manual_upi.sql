-- Link the existing Agency approval + passenger-manifest workflow to the isolated
-- manual UPI ledger. Hotel, Taxi and non-Agency payment flows remain unchanged.

alter table public.agency_package_bookings
  add column if not exists legacy_booking_id integer
  references public.bookings(id) on delete restrict;

create index if not exists agency_package_bookings_legacy_booking_idx
  on public.agency_package_bookings(legacy_booking_id)
  where legacy_booking_id is not null;

create unique index if not exists agency_package_bookings_one_open_legacy_booking
  on public.agency_package_bookings(legacy_booking_id)
  where legacy_booking_id is not null
    and payment_status in ('pending_verification','confirmed');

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
  v_token numeric(12,2);
  v_existing uuid;
  v_result uuid;
begin
  if v_customer is null then
    raise exception 'Please sign in before submitting payment details';
  end if;
  if p_utr_number !~ '^[0-9]{12}$' then
    raise exception 'UTR must contain exactly 12 digits';
  end if;

  select * into v_booking
  from public.bookings b
  where b.id = p_booking_id
    and b.customer_id = v_customer
    and lower(coalesce(b.status,'')) in ('approved','confirmed')
    and b.hotel_id is null
    and b.booking_type is distinct from 'taxi';

  if not found then
    raise exception 'Approved Agency booking not found for this account';
  end if;
  if coalesce(v_booking.package_id,'') !~ '^[0-9]+$' then
    raise exception 'This booking is not linked to a supported Agency package';
  end if;

  select * into v_manifest
  from public.customer_passenger_manifests m
  where m.booking_id = p_booking_id
    and m.customer_id = v_customer;

  if not found then
    raise exception 'Save the passenger manifest before opening payment checkout';
  end if;

  select * into v_package
  from public.packages p
  where p.id = v_booking.package_id::bigint
    and p.agency_id = v_booking.agency_id
    and p.agency_base_price > 0
    and exists (
      select 1 from public.profiles pr
      where pr.id = p.agency_id and pr.is_approved = true
    );

  if not found then
    raise exception 'This Agency package needs an active agency and a configured vendor base price before manual UPI checkout';
  end if;

  select u.email into v_email from auth.users u where u.id = v_customer;
  select pr.phone into v_vendor_phone from public.profiles pr where pr.id = v_package.agency_id;
  v_customer_phone := regexp_replace(coalesce(v_manifest.whatsapp_mobile_number,''),'[^0-9]','','g');
  if length(v_customer_phone) = 12 and left(v_customer_phone,2) = '91' then
    v_customer_phone := right(v_customer_phone,10);
  end if;
  if v_customer_phone !~ '^[6-9][0-9]{9} round(v_package.agency_base_price * 0.15, 2);

  select apb.id into v_existing
  from public.agency_package_bookings apb
  where apb.legacy_booking_id = p_booking_id
    and apb.payment_status = 'pending_verification'
  limit 1;

  if v_existing is not null then
    raise exception 'A UTR for this booking is already awaiting admin verification';
  end if;

  insert into public.agency_package_bookings (
    package_id, customer_id, agency_id, package_title,
    customer_name, customer_email, customer_phone, travel_date, guest_count,
    vendor_base_price, platform_token_rate, platform_token_amount,
    customer_total_amount, utr_number, vendor_phone_snapshot, legacy_booking_id
  ) values (
    v_package.id, v_customer, v_package.agency_id,
    coalesce(v_package.title, v_package.destination, v_booking.package_title, 'Agency tour package'),
    v_manifest.leader_traveler_name, v_email, v_customer_phone,
    v_booking.travel_date, v_manifest.total_passengers,
    v_package.agency_base_price, 0.1500, v_token,
    v_package.agency_base_price + v_token, p_utr_number, v_vendor_phone, p_booking_id
  )
  returning id into v_result;

  return v_result;
exception
  when unique_violation then
    raise exception 'This UTR or booking already has an active UTR submission. Check the number and try again.';
end;
$$;

revoke all on function private.submit_agency_booking_utr_internal(integer,text)
  from public, anon;
grant execute on function private.submit_agency_booking_utr_internal(integer,text)
  to authenticated;

create or replace function public.submit_agency_booking_utr(
  p_booking_id integer,
  p_utr_number text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.submit_agency_booking_utr_internal(p_booking_id,p_utr_number);
$$;

revoke all on function public.submit_agency_booking_utr(integer,text)
  from public, anon;
grant execute on function public.submit_agency_booking_utr(integer,text)
  to authenticated;

-- When an admin confirms a linked UTR, unlock the existing booking/contact
-- workflow by marking that exact legacy booking paid. Rejections do not change it.
create or replace function private.sync_confirmed_agency_utr_to_legacy_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'confirmed'
     and old.payment_status is distinct from 'confirmed'
     and new.legacy_booking_id is not null then
    update public.bookings
      set status = 'paid'
      where id = new.legacy_booking_id
        and customer_id = new.customer_id
        and lower(coalesce(status,'')) in ('approved','confirmed');
  end if;
  return new;
end;
$$;

revoke all on function private.sync_confirmed_agency_utr_to_legacy_booking()
  from public, anon, authenticated;

drop trigger if exists agency_utr_sync_legacy_booking on public.agency_package_bookings;
create trigger agency_utr_sync_legacy_booking
  after update of payment_status on public.agency_package_bookings
  for each row execute function private.sync_confirmed_agency_utr_to_legacy_booking();

comment on column public.agency_package_bookings.legacy_booking_id is
  'Optional link to an already-approved public.bookings Agency request; null for direct package checkout.';
 then
    raise exception 'Saved manifest must contain a valid 10-digit Indian WhatsApp number';
  end if;
  if v_manifest.total_passengers not between 1 and 50 then
    raise exception 'Passenger manifest must contain between 1 and 50 guests for this checkout';
  end if;

  v_token := round(v_package.agency_base_price * 0.15, 2);

  select apb.id into v_existing
  from public.agency_package_bookings apb
  where apb.legacy_booking_id = p_booking_id
    and apb.payment_status = 'pending_verification'
  limit 1;

  if v_existing is not null then
    raise exception 'A UTR for this booking is already awaiting admin verification';
  end if;

  insert into public.agency_package_bookings (
    package_id, customer_id, agency_id, package_title,
    customer_name, customer_email, customer_phone, travel_date, guest_count,
    vendor_base_price, platform_token_rate, platform_token_amount,
    customer_total_amount, utr_number, vendor_phone_snapshot, legacy_booking_id
  ) values (
    v_package.id, v_customer, v_package.agency_id,
    coalesce(v_package.title, v_package.destination, v_booking.package_title, 'Agency tour package'),
    v_manifest.leader_traveler_name, v_email, v_manifest.whatsapp_mobile_number,
    v_booking.travel_date, v_manifest.total_passengers,
    v_package.agency_base_price, 0.1500, v_token,
    v_package.agency_base_price + v_token, p_utr_number, v_vendor_phone, p_booking_id
  )
  returning id into v_result;

  return v_result;
exception
  when unique_violation then
    raise exception 'This UTR or booking already has an active UTR submission. Check the number and try again.';
end;
$$;

revoke all on function private.submit_agency_booking_utr_internal(integer,text)
  from public, anon;
grant execute on function private.submit_agency_booking_utr_internal(integer,text)
  to authenticated;

create or replace function public.submit_agency_booking_utr(
  p_booking_id integer,
  p_utr_number text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.submit_agency_booking_utr_internal(p_booking_id,p_utr_number);
$$;

revoke all on function public.submit_agency_booking_utr(integer,text)
  from public, anon;
grant execute on function public.submit_agency_booking_utr(integer,text)
  to authenticated;

-- When an admin confirms a linked UTR, unlock the existing booking/contact
-- workflow by marking that exact legacy booking paid. Rejections do not change it.
create or replace function private.sync_confirmed_agency_utr_to_legacy_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'confirmed'
     and old.payment_status is distinct from 'confirmed'
     and new.legacy_booking_id is not null then
    update public.bookings
      set status = 'paid'
      where id = new.legacy_booking_id
        and customer_id = new.customer_id
        and lower(coalesce(status,'')) in ('approved','confirmed');
  end if;
  return new;
end;
$$;

revoke all on function private.sync_confirmed_agency_utr_to_legacy_booking()
  from public, anon, authenticated;

drop trigger if exists agency_utr_sync_legacy_booking on public.agency_package_bookings;
create trigger agency_utr_sync_legacy_booking
  after update of payment_status on public.agency_package_bookings
  for each row execute function private.sync_confirmed_agency_utr_to_legacy_booking();

comment on column public.agency_package_bookings.legacy_booking_id is
  'Optional link to an already-approved public.bookings Agency request; null for direct package checkout.';
