-- Store the vendor/payment WhatsApp contact against the exact booking dispatch.
-- A dedicated booking-level contact avoids using an unrelated agency or admin number.
alter table public.agency_booking_vehicle_assignments
  add column if not exists vendor_whatsapp_number text;

alter table public.agency_booking_vehicle_assignments
  drop constraint if exists agency_booking_vehicle_assignments_vendor_whatsapp_number_check;

alter table public.agency_booking_vehicle_assignments
  add constraint agency_booking_vehicle_assignments_vendor_whatsapp_number_check
  check (
    vendor_whatsapp_number is null
    or vendor_whatsapp_number ~ '^[6-9][0-9]{9}$'
  );

comment on column public.agency_booking_vehicle_assignments.vendor_whatsapp_number is
  'Booking-specific Indian mobile number for vendor/payment coordination on WhatsApp; 10 digits, begins 6-9.';
