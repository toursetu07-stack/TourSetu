-- Remove the legacy public owner-phone surface. Public hotel discovery uses
-- public_hotel_inventory, which deliberately excludes owner_phone.
revoke select on table public.hotels from anon,authenticated;
grant select(hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,
 room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,
 proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image) on public.hotels to anon,authenticated;

-- Old approval fields exposed hotel payment phone/instructions directly on the
-- customer-readable booking row. Keep the canonical contacts in the private
-- contact table and reveal them only through get_hotel_booking_contacts().
create or replace function private.clear_legacy_hotel_payment_contact_fields()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 new.payment_contact_number:=null;
 new.payment_instructions:=null;
 return new;
end $$;
revoke all on function private.clear_legacy_hotel_payment_contact_fields() from public,anon,authenticated;
drop trigger if exists clear_legacy_hotel_payment_contact_fields on public.hotel_bookings;
create trigger clear_legacy_hotel_payment_contact_fields
before insert or update of payment_contact_number,payment_instructions on public.hotel_bookings
for each row execute function private.clear_legacy_hotel_payment_contact_fields();

alter table public.hotel_bookings disable trigger guard_hotel_booking_mutation;
update public.hotel_bookings set payment_contact_number=null,payment_instructions=null
where payment_contact_number is not null or payment_instructions is not null;
alter table public.hotel_bookings enable trigger guard_hotel_booking_mutation;