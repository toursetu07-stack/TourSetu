-- Allow only verified TourSetu admins to read passenger pickup/manifest
-- and assigned vehicle details required for vendor operations messages.
-- No customer or agency access is broadened by these policies.

drop policy if exists toursetu_admin_read_vendor_ops_manifest
  on public.customer_passenger_manifests;
create policy toursetu_admin_read_vendor_ops_manifest
  on public.customer_passenger_manifests
  for select
  to authenticated
  using (public.is_toursetu_admin());

drop policy if exists toursetu_admin_read_vendor_ops_vehicle_assignments
  on public.agency_booking_vehicle_assignments;
create policy toursetu_admin_read_vendor_ops_vehicle_assignments
  on public.agency_booking_vehicle_assignments
  for select
  to authenticated
  using (public.is_toursetu_admin());
