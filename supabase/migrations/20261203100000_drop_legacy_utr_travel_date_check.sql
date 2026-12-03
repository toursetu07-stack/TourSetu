-- agency_package_bookings is a payment ledger, not a booking-date validator.
-- Legacy approved bookings may legitimately have travel dates before today;
-- their UTR submissions must preserve the original date instead of failing
-- during ledger insertion. New manual-UPI package checkout continues to
-- validate p_travel_date >= current_date in
-- private.submit_agency_package_utr_internal().
alter table public.agency_package_bookings
  drop constraint if exists agency_package_bookings_travel_date_check;

comment on column public.agency_package_bookings.travel_date is
  'Original scheduled travel date copied from the booking; historical dates are valid for payment-ledger records.';
