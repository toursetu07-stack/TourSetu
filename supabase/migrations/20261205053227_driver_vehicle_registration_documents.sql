-- Add dedicated private-storage paths for the five compulsory vehicle registration uploads.
-- Existing driver rows remain valid; new registration validates and saves all five paths.
alter table public.driver_profiles
  add column if not exists car_rc_url text,
  add column if not exists car_insurance_url text,
  add column if not exists car_front_photo_url text,
  add column if not exists car_back_photo_url text,
  add column if not exists car_number_plate_photo_url text;

comment on column public.driver_profiles.car_rc_url is 'Private Storage path for the driver vehicle registration certificate.';
comment on column public.driver_profiles.car_insurance_url is 'Private Storage path for the driver vehicle insurance document.';
comment on column public.driver_profiles.car_front_photo_url is 'Private Storage path for the driver vehicle front photo.';
comment on column public.driver_profiles.car_back_photo_url is 'Private Storage path for the driver vehicle rear photo.';
comment on column public.driver_profiles.car_number_plate_photo_url is 'Private Storage path for the driver vehicle number plate photo.';
