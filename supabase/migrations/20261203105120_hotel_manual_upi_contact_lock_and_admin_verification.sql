-- Server-authoritative hotel booking price split, customer UTR RPC and contact gate.
create or replace function public.guard_hotel_booking_insert()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_price numeric; v_room_type text; v_hotel_name text; v_city text; v_address text; v_available integer; v_nights integer; v_subtotal numeric;
begin
 if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
 if new.customer_id is distinct from (select auth.uid()) then raise exception 'Booking customer must match the authenticated user'; end if;
 if new.booking_status is distinct from 'pending' or new.payment_status is distinct from 'unpaid' then raise exception 'New hotel bookings must start pending and unpaid'; end if;
 if new.room_category_id is null or new.rooms_booked is null or new.rooms_booked<1 then raise exception 'A valid room category and room count are required'; end if;
 if new.check_in_date is null or new.check_out_date is null or new.check_in_date<current_date or new.check_out_date<=new.check_in_date then raise exception 'Invalid hotel booking dates'; end if;
 select rc.price_per_night,rc.room_type,rc.available_rooms,h.hotel_name,h.city,h.address
 into v_price,v_room_type,v_available,v_hotel_name,v_city,v_address
 from public.room_categories rc join public.hotels h on h.hotel_id=rc.hotel_id
 where rc.id=new.room_category_id and h.status='active' and coalesce(h.hide_from_search,false)=false for update of rc;
 if not found then raise exception 'Hotel room category is not currently bookable'; end if;
 if new.rooms_booked>v_available then raise exception 'Requested rooms exceed current availability'; end if;
 v_nights:=new.check_out_date-new.check_in_date; v_subtotal:=round(v_price*new.rooms_booked*v_nights,2);
 new.hotel_name:=v_hotel_name; new.room_type:=v_room_type; new.location:=trim(both ', ' from coalesce(v_city,'')||', '||coalesce(v_address,''));
 new.price_per_night:=v_price; new.total_nights:=v_nights; new.subtotal_amount:=v_subtotal;
 new.hotel_base_amount:=v_subtotal; new.platform_commission_rate:=0.1500;
 new.platform_commission_amount:=round(v_subtotal*0.15,2);
 new.customer_total_amount:=round(v_subtotal+new.platform_commission_amount,2);
 new.vendor_balance_amount:=v_subtotal; new.gateway_fee:=0; new.service_fee:=new.platform_commission_amount;
 new.total_amount:=new.customer_total_amount; new.utr_number:=null; new.manual_upi_status:='not_submitted';
 new.utr_verification_note:=null; new.utr_verified_by:=null; new.utr_verified_at:=null;
 new.cancellation_policy_agreed:=true; new.booking_status:='pending'; new.payment_status:='unpaid';
 return new;
end $$;

create or replace function public.guard_hotel_booking_mutation()
returns trigger language plpgsql security definer set search_path=''
as $$
declare uid uuid:=(select auth.uid()); owner_id uuid;
begin
 if (select auth.role())='service_role' and new.booking_status='completed' and old.booking_status='approved' and old.payment_status='paid' then return new; end if;
 if uid is null then raise exception 'Authentication required'; end if;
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
   or (new.customer_phone is distinct from old.customer_phone and not(new.customer_phone is null and exists(
    select 1 from private.hotel_booking_contacts c where c.booking_id=old.id and c.customer_phone=btrim(old.customer_phone))))
   or new.payment_contact_number is distinct from old.payment_contact_number or new.payment_instructions is distinct from old.payment_instructions
   or new.approved_at is distinct from old.approved_at or new.denied_at is distinct from old.denied_at
   or new.utr_number is distinct from old.utr_number or new.manual_upi_status is distinct from old.manual_upi_status
   or new.utr_verification_note is distinct from old.utr_verification_note or new.utr_verified_by is distinct from old.utr_verified_by
   or new.utr_verified_at is distinct from old.utr_verified_at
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
  then raise exception 'Hotel owners cannot modify protected hotel booking or payment fields'; end if;
  if new.booking_status is distinct from old.booking_status and not(old.booking_status='pending' and new.booking_status in ('approved','denied')) then
   raise exception 'Invalid hotel owner booking status transition'; end if;
 else raise exception 'You are not allowed to modify this hotel booking'; end if;
 return new;
end $$;

create or replace function private.guard_hotel_manual_upi_verification()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.manual_upi_status is distinct from old.manual_upi_status then
  if not public.is_toursetu_admin() then raise exception 'Only an active TourSetu admin can verify hotel UTRs'; end if;
  if old.manual_upi_status<>'pending_verification' or new.manual_upi_status not in ('paid','rejected') then raise exception 'Only pending hotel UTR submissions can be verified'; end if;
  new.utr_verified_by:=(select auth.uid()); new.utr_verified_at:=now();
  insert into public.toursetu_admin_audit_log(actor_user_id,action,entity_type,entity_id,details)
  values((select auth.uid()),case when new.manual_upi_status='paid' then 'hotel_manual_upi_confirmed' else 'hotel_manual_upi_rejected' end,
   'hotel_booking',new.id::text,jsonb_build_object('utr_number',new.utr_number,'previous_status',old.manual_upi_status,'new_status',new.manual_upi_status,
   'verification_note',new.utr_verification_note,'hotel_base_amount',new.hotel_base_amount,'platform_commission_amount',new.platform_commission_amount,
   'customer_total_amount',new.customer_total_amount));
 end if;
 return new;
end $$;
revoke all on function private.guard_hotel_manual_upi_verification() from public,anon,authenticated;
drop trigger if exists guard_hotel_manual_upi_verification on public.hotel_bookings;
create trigger guard_hotel_manual_upi_verification before update of manual_upi_status on public.hotel_bookings
for each row execute function private.guard_hotel_manual_upi_verification();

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
 update public.hotel_bookings set utr_number=p_utr_number,manual_upi_status='pending_verification',booking_status='confirmed',utr_verification_note=null where id=p_booking_id;
 return p_booking_id;
exception when unique_violation then raise exception 'This UTR has already been submitted for another TourSetu booking.';
end $$;
revoke all on function private.submit_hotel_booking_utr_internal(uuid,text) from public,anon;
grant execute on function private.submit_hotel_booking_utr_internal(uuid,text) to authenticated;
create or replace function public.submit_hotel_booking_utr(p_booking_id uuid,p_utr_number text)
returns uuid language sql set search_path='' as $$ select private.submit_hotel_booking_utr_internal(p_booking_id,p_utr_number); $$;
revoke all on function public.submit_hotel_booking_utr(uuid,text) from public,anon;
grant execute on function public.submit_hotel_booking_utr(uuid,text) to authenticated;

create or replace function public.get_hotel_booking_contacts(p_booking_id uuid)
returns table(is_shared boolean,customer_phone text,owner_phone text)
language plpgsql security definer set search_path=''
as $$
declare uid uuid:=(select auth.uid());
begin
 if uid is null then raise exception 'Authentication required'; end if;
 return query select (hb.booking_status in ('approved','confirmed') and hb.manual_upi_status='paid'
  and nullif(btrim(c.customer_phone),'') is not null and nullif(btrim(c.owner_phone),'') is not null),
  case when hb.booking_status in ('approved','confirmed') and hb.manual_upi_status='paid'
   and nullif(btrim(c.customer_phone),'') is not null and nullif(btrim(c.owner_phone),'') is not null then c.customer_phone else null end,
  case when hb.booking_status in ('approved','confirmed') and hb.manual_upi_status='paid'
   and nullif(btrim(c.customer_phone),'') is not null and nullif(btrim(c.owner_phone),'') is not null then c.owner_phone else null end
 from public.hotel_bookings hb join public.room_categories rc on rc.id=hb.room_category_id join public.hotels h on h.hotel_id=rc.hotel_id
 left join private.hotel_booking_contacts c on c.booking_id=hb.id where hb.id=p_booking_id and (hb.customer_id=uid or h.owner_id=uid);
end $$;
revoke all on function public.get_hotel_booking_contacts(uuid) from public,anon;
grant execute on function public.get_hotel_booking_contacts(uuid) to authenticated;

create or replace function public.get_hotel_booking_admin_contacts(p_booking_id uuid)
returns table(customer_phone text,owner_phone text)
language plpgsql security definer set search_path=''
as $$
begin
 if (select auth.uid()) is null or not public.is_toursetu_admin() then raise exception 'Admin access required'; end if;
 return query select c.customer_phone,coalesce(c.owner_phone,h.owner_phone)
 from public.hotel_bookings hb join public.room_categories rc on rc.id=hb.room_category_id join public.hotels h on h.hotel_id=rc.hotel_id
 left join private.hotel_booking_contacts c on c.booking_id=hb.id where hb.id=p_booking_id;
end $$;
revoke all on function public.get_hotel_booking_admin_contacts(uuid) from public,anon;
grant execute on function public.get_hotel_booking_admin_contacts(uuid) to authenticated;

create or replace function public.sync_hotel_booking_financials()
returns trigger language plpgsql set search_path='' as $$ begin return new; end $$;
create or replace function public.trg_hotel_referral_reward()
returns trigger language plpgsql security definer set search_path='public'
as $$
begin
 if new.manual_upi_status='paid' and coalesce(old.manual_upi_status,'')<>'paid' then
  perform public.create_referral_reward('hotel_booking',new.id::text,new.customer_id,coalesce(new.hotel_base_amount,0),0.15);
 end if;
 return new;
end $$;
drop trigger if exists hotel_referral_reward_trigger on public.hotel_bookings;
create trigger hotel_referral_reward_trigger after update of manual_upi_status on public.hotel_bookings
for each row execute function public.trg_hotel_referral_reward();