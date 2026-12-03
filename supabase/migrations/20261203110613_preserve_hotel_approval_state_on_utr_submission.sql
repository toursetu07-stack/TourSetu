-- UTR submission confirms only the commission submission, not the hotel's
-- booking state. Preserve the existing APPROVED/CONFIRMED state until the
-- hotel owner completes the stay; the commission status is tracked separately.
create or replace function public.guard_hotel_booking_mutation()
returns trigger language plpgsql security definer set search_path=''
as $$
declare uid uuid:=(select auth.uid()); owner_id uuid;
begin
 if (select auth.role())='service_role' and new.booking_status='completed' and old.booking_status='approved' and old.payment_status='paid' then return new; end if;
 if uid is null then raise exception 'Authentication required'; end if;
 if current_setting('toursetu.hotel_utr_submit',true)='on' then
  if uid is distinct from old.customer_id or old.booking_status not in ('approved','confirmed')
   or old.manual_upi_status not in ('not_submitted','rejected') or new.utr_number !~ '^[0-9]{12}$'
   or new.manual_upi_status is distinct from 'pending_verification' or new.booking_status is distinct from old.booking_status
   or new.customer_id is distinct from old.customer_id or new.room_category_id is distinct from old.room_category_id
   or new.hotel_base_amount is distinct from old.hotel_base_amount or new.platform_commission_amount is distinct from old.platform_commission_amount
   or new.customer_total_amount is distinct from old.customer_total_amount or new.vendor_balance_amount is distinct from old.vendor_balance_amount
   or new.payment_status is distinct from old.payment_status or new.guests_count is distinct from old.guests_count
  then raise exception 'Invalid hotel commission UTR submission'; end if;
  return new;
 end if;
 if public.is_toursetu_admin() then
  if new.customer_id is distinct from old.customer_id or new.room_category_id is distinct from old.room_category_id
   or new.hotel_name is distinct from old.hotel_name or new.room_type is distinct from old.room_type or new.location is distinct from old.location
   or new.check_in_date is distinct from old.check_in_date or new.check_out_date is distinct from old.check_out_date
   or new.rooms_booked is distinct from old.rooms_booked or new.price_per_night is distinct from old.price_per_night
   or new.total_nights is distinct from old.total_nights or new.subtotal_amount is distinct from old.subtotal_amount
   or new.hotel_base_amount is distinct from old.hotel_base_amount or new.platform_commission_rate is distinct from old.platform_commission_rate
   or new.platform_commission_amount is distinct from old.platform_commission_amount or new.customer_total_amount is distinct from old.customer_total_amount
   or new.vendor_balance_amount is distinct from old.vendor_balance_amount or new.gateway_fee is distinct from old.gateway_fee
   or new.service_fee is distinct from old.service_fee or new.total_amount is distinct from old.total_amount
   or new.utr_number is distinct from old.utr_number or new.payment_status is distinct from old.payment_status
   or new.booking_status is distinct from old.booking_status or new.customer_phone is distinct from old.customer_phone
   or new.payment_contact_number is distinct from old.payment_contact_number or new.payment_instructions is distinct from old.payment_instructions
   or new.guests_count is distinct from old.guests_count
  then raise exception 'Admins may only verify hotel manual UPI submissions'; end if;
  return new;
 end if;
 select h.owner_id into owner_id from public.room_categories rc join public.hotels h on h.hotel_id=rc.hotel_id where rc.id=old.room_category_id;
 if uid=old.customer_id then
  if new.customer_id is distinct from old.customer_id or new.room_category_id is distinct from old.room_category_id
   or new.hotel_name is distinct from old.hotel_name or new.room_type is distinct from old.room_type or new.location is distinct from old.location
   or new.check_in_date is distinct from old.check_in_date or new.check_out_date is distinct from old.check_out_date
   or new.rooms_booked is distinct from old.rooms_booked or new.price_per_night is distinct from old.price_per_night
   or new.total_nights is distinct from old.total_nights or new.subtotal_amount is distinct from old.subtotal_amount
   or new.hotel_base_amount is distinct from old.hotel_base_amount or new.platform_commission_rate is distinct from old.platform_commission_rate
   or new.platform_commission_amount is distinct from old.platform_commission_amount or new.customer_total_amount is distinct from old.customer_total_amount
   or new.vendor_balance_amount is distinct from old.vendor_balance_amount or new.gateway_fee is distinct from old.gateway_fee
   or new.service_fee is distinct from old.service_fee or new.total_amount is distinct from old.total_amount
   or new.cancellation_policy_agreed is distinct from old.cancellation_policy_agreed or new.customer_email is distinct from old.customer_email
   or (new.customer_phone is distinct from old.customer_phone and not(new.customer_phone is null and exists(select 1 from private.hotel_booking_contacts c where c.booking_id=old.id and c.customer_phone=btrim(old.customer_phone))))
   or new.payment_contact_number is distinct from old.payment_contact_number or new.payment_instructions is distinct from old.payment_instructions
   or new.approved_at is distinct from old.approved_at or new.denied_at is distinct from old.denied_at
   or new.utr_number is distinct from old.utr_number or new.manual_upi_status is distinct from old.manual_upi_status
   or new.utr_verification_note is distinct from old.utr_verification_note or new.utr_verified_by is distinct from old.utr_verified_by
   or new.utr_verified_at is distinct from old.utr_verified_at or new.guests_count is distinct from old.guests_count
  then raise exception 'Customers cannot modify protected hotel booking fields'; end if;
  if new.booking_status is distinct from old.booking_status then
   if new.booking_status='confirmed' and old.booking_status not in ('approved','confirmed') then raise exception 'Hotel booking can be confirmed only after approval'; end if;
   if new.booking_status='cancelled' and old.booking_status not in ('pending','approved','confirmed') then raise exception 'Hotel booking cannot be cancelled from its current state'; end if;
   if new.booking_status not in ('cancelled','confirmed') then raise exception 'Invalid customer hotel booking status transition'; end if;
  end if;
  if new.payment_status is distinct from old.payment_status then raise exception 'Hotel base payment status is managed separately from the TourSetu commission UTR'; end if;
 elsif uid=owner_id then
  if new.customer_id is distinct from old.customer_id or new.room_category_id is distinct from old.room_category_id
   or new.hotel_name is distinct from old.hotel_name or new.room_type is distinct from old.room_type or new.location is distinct from old.location
   or new.check_in_date is distinct from old.check_in_date or new.check_out_date is distinct from old.check_out_date
   or new.rooms_booked is distinct from old.rooms_booked or new.price_per_night is distinct from old.price_per_night
   or new.total_nights is distinct from old.total_nights or new.subtotal_amount is distinct from old.subtotal_amount
   or new.hotel_base_amount is distinct from old.hotel_base_amount or new.platform_commission_rate is distinct from old.platform_commission_rate
   or new.platform_commission_amount is distinct from old.platform_commission_amount or new.customer_total_amount is distinct from old.customer_total_amount
   or new.vendor_balance_amount is distinct from old.vendor_balance_amount or new.gateway_fee is distinct from old.gateway_fee
   or new.service_fee is distinct from old.service_fee or new.total_amount is distinct from old.total_amount
   or new.customer_email is distinct from old.customer_email or new.customer_phone is distinct from old.customer_phone
   or new.payment_status is distinct from old.payment_status or new.utr_number is distinct from old.utr_number
   or new.manual_upi_status is distinct from old.manual_upi_status or new.utr_verification_note is distinct from old.utr_verification_note
   or new.utr_verified_by is distinct from old.utr_verified_by or new.utr_verified_at is distinct from old.utr_verified_at
   or new.guests_count is distinct from old.guests_count
  then raise exception 'Hotel owners cannot modify protected hotel booking or payment fields'; end if;
  if new.booking_status is distinct from old.booking_status and not(old.booking_status='pending' and new.booking_status in ('approved','denied')) then raise exception 'Invalid hotel owner booking status transition'; end if;
 else raise exception 'You are not allowed to modify this hotel booking'; end if;
 return new;
end $$;

create or replace function private.submit_hotel_booking_utr_internal(p_booking_id uuid,p_utr_number text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare uid uuid:=(select auth.uid()); b public.hotel_bookings%rowtype;
begin
 if uid is null then raise exception 'Please sign in before submitting payment details'; end if;
 if p_utr_number !~ '^[0-9]{12}$' then raise exception 'UTR must contain exactly 12 digits'; end if;
 select * into b from public.hotel_bookings where id=p_booking_id and customer_id=uid for update;
 if not found then raise exception 'Hotel booking not found for this account'; end if;
 if b.booking_status not in ('approved','confirmed') then raise exception 'Waiting for hotel approval'; end if;
 if b.manual_upi_status not in ('not_submitted','rejected') then raise exception 'A UTR is already submitted or verified for this booking'; end if;
 if b.hotel_base_amount<=0 or b.platform_commission_amount<=0 then raise exception 'Hotel booking price split is unavailable'; end if;
 perform set_config('toursetu.hotel_utr_submit','on',true);
 update public.hotel_bookings set utr_number=p_utr_number,manual_upi_status='pending_verification',utr_verification_note=null where id=p_booking_id;
 return p_booking_id;
exception when unique_violation then raise exception 'This UTR has already been submitted for another TourSetu booking.';
end $$;