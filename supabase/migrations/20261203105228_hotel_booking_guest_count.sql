alter table public.hotel_bookings add column if not exists guests_count integer not null default 1;
alter table public.hotel_bookings add constraint hotel_bookings_guests_count_check check(guests_count between 1 and 50);
create or replace function private.guard_hotel_booking_guest_count()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.guests_count is distinct from old.guests_count and (select auth.role()) is distinct from 'service_role'
  and not public.is_toursetu_admin() then raise exception 'Guest count is protected after hotel booking submission'; end if;
 return new;
end $$;
revoke all on function private.guard_hotel_booking_guest_count() from public,anon,authenticated;
drop trigger if exists guard_hotel_booking_guest_count on public.hotel_bookings;
create trigger guard_hotel_booking_guest_count before update of guests_count on public.hotel_bookings
for each row execute function private.guard_hotel_booking_guest_count();