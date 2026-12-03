-- Remove the unused duplicate RPC and read policy from the parallel implementation.
-- The canonical audited implementation is mark_agency_vendor_balance_received.
drop policy if exists agency_package_booking_agency_read on public.agency_package_bookings;
drop function if exists public.mark_vendor_balance_received(uuid,text);
drop function if exists private.mark_vendor_balance_received_internal(uuid,text);
