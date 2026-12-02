-- Extend the existing Vault-authenticated booking webhook to manual-UPI UTR submissions.
-- The existing notify_booking_webhook() function calls the notify-booking Edge Function
-- using the server-only notify_booking_service_key stored in Supabase Vault.
-- No service credentials or admin authorization are exposed to the browser.

drop trigger if exists notify_admin_on_agency_utr on public.agency_package_bookings;
create trigger notify_admin_on_agency_utr
  after insert on public.agency_package_bookings
  for each row
  execute function public.notify_booking_webhook();

comment on trigger notify_admin_on_agency_utr on public.agency_package_bookings is
  'Sends a server-side Resend email to the TourSetu admin whenever a customer submits an Agency package UTR.';
