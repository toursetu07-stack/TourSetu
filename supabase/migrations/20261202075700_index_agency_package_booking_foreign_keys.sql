-- Add covering indexes for the two foreign keys on the isolated package booking ledger.
create index if not exists agency_package_bookings_package_idx
  on public.agency_package_bookings(package_id);
create index if not exists agency_package_bookings_verified_by_idx
  on public.agency_package_bookings(verified_by);

-- Consolidate the customer/admin read predicates into one policy to avoid
-- duplicate permissive SELECT policy evaluation.
drop policy if exists agency_package_booking_customer_read on public.agency_package_bookings;
drop policy if exists agency_package_booking_admin_read on public.agency_package_bookings;
create policy agency_package_booking_read_own_or_admin
  on public.agency_package_bookings for select to authenticated
  using (
    customer_id = (select auth.uid())
    or public.is_toursetu_admin()
  );
