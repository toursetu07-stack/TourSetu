-- Agency tour-package manual UPI token checkout only.
-- Deliberately separate from public.bookings so Hotel, Taxi and legacy gateway flows are untouched.

create schema if not exists private;

alter table public.packages
  add column if not exists agency_base_price numeric(12,2)
  check (agency_base_price is null or agency_base_price >= 0);

comment on column public.packages.agency_base_price is
  'Agency tour-package vendor base price (INR) used only by the manual-UPI package checkout flow.';

-- packages uses column-level grants in production; explicitly expose only this
-- new price column to the same roles already allowed to read/create packages.
grant select (agency_base_price) on public.packages to anon, authenticated;
grant insert (agency_base_price) on public.packages to authenticated;
grant update (agency_base_price) on public.packages to authenticated;

create table if not exists public.agency_package_bookings (
  id uuid primary key default gen_random_uuid(),
  package_id bigint not null references public.packages(id) on delete restrict,
  customer_id uuid not null references auth.users(id) on delete restrict,
  agency_id uuid not null references auth.users(id) on delete restrict,
  package_title text not null,
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 100),
  customer_email text,
  customer_phone text not null check (customer_phone ~ '^[6-9][0-9]{9}$'),
  travel_date date not null check (travel_date >= current_date),
  guest_count integer not null check (guest_count between 1 and 50),
  vendor_base_price numeric(12,2) not null check (vendor_base_price > 0),
  platform_token_rate numeric(5,4) not null default 0.1500 check (platform_token_rate = 0.1500),
  platform_token_amount numeric(12,2) not null check (platform_token_amount = round(vendor_base_price * platform_token_rate, 2)),
  customer_total_amount numeric(12,2) not null check (customer_total_amount = vendor_base_price + platform_token_amount),
  utr_number text not null check (utr_number ~ '^[0-9]{12}$'),
  payment_status text not null default 'pending_verification'
    check (payment_status in ('pending_verification','confirmed','rejected')),
  verification_note text,
  vendor_phone_snapshot text,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists agency_package_bookings_utr_unique
  on public.agency_package_bookings(utr_number);
create index if not exists agency_package_bookings_customer_idx
  on public.agency_package_bookings(customer_id, created_at desc);
create index if not exists agency_package_bookings_admin_status_idx
  on public.agency_package_bookings(payment_status, created_at desc);
create index if not exists agency_package_bookings_agency_idx
  on public.agency_package_bookings(agency_id, created_at desc);

alter table public.agency_package_bookings enable row level security;
revoke all on public.agency_package_bookings from public, anon, authenticated;
grant select on public.agency_package_bookings to authenticated;
grant update (payment_status, verification_note, verified_by, verified_at, updated_at)
  on public.agency_package_bookings to authenticated;

drop policy if exists agency_package_booking_customer_read on public.agency_package_bookings;
create policy agency_package_booking_customer_read
  on public.agency_package_bookings for select to authenticated
  using (customer_id = (select auth.uid()));

drop policy if exists agency_package_booking_admin_read on public.agency_package_bookings;
create policy agency_package_booking_admin_read
  on public.agency_package_bookings for select to authenticated
  using (public.is_toursetu_admin());

drop policy if exists agency_package_booking_admin_update on public.agency_package_bookings;
create policy agency_package_booking_admin_update
  on public.agency_package_bookings for update to authenticated
  using (public.is_toursetu_admin())
  with check (public.is_toursetu_admin());

drop policy if exists packages_admin_price_update on public.packages;
create policy packages_admin_price_update
  on public.packages for update to authenticated
  using (public.is_toursetu_admin())
  with check (public.is_toursetu_admin());

grant update (agency_base_price) on public.packages to authenticated;

-- Authenticated customers submit a package booking through this constrained RPC.
-- No direct INSERT permission is granted on the booking table.
create or replace function private.submit_agency_package_utr_internal(
  p_package_id bigint,
  p_customer_name text,
  p_customer_phone text,
  p_travel_date date,
  p_guest_count integer,
  p_utr_number text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer uuid := (select auth.uid());
  v_email text;
  v_agency uuid;
  v_title text;
  v_base numeric(12,2);
  v_token numeric(12,2);
  v_vendor_phone text;
  v_booking_id uuid;
begin
  if v_customer is null then
    raise exception 'Please sign in before submitting payment details';
  end if;
  if p_customer_name is null or char_length(trim(p_customer_name)) not between 2 and 100 then
    raise exception 'Enter a valid customer name';
  end if;
  if p_customer_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number';
  end if;
  if p_travel_date is null or p_travel_date < current_date then
    raise exception 'Travel date must be today or later';
  end if;
  if p_guest_count is null or p_guest_count not between 1 and 50 then
    raise exception 'Guest count must be between 1 and 50';
  end if;
  if p_utr_number !~ '^[0-9]{12}$' then
    raise exception 'UTR must contain exactly 12 digits';
  end if;

  select p.agency_id, coalesce(p.title,p.destination), p.agency_base_price
    into v_agency, v_title, v_base
  from public.packages p
  where p.id = p_package_id
    and p.agency_id is not null
    and p.agency_base_price is not null
    and p.agency_base_price > 0
    and exists (
      select 1 from public.profiles pr
      where pr.id = p.agency_id and pr.is_approved = true
    );

  if not found then
    raise exception 'This agency package is unavailable for manual-UPI checkout';
  end if;

  select u.email into v_email from auth.users u where u.id = v_customer;
  select pr.phone into v_vendor_phone from public.profiles pr where pr.id = v_agency;

  v_token := round(v_base * 0.15, 2);

  insert into public.agency_package_bookings (
    package_id, customer_id, agency_id, package_title,
    customer_name, customer_email, customer_phone, travel_date, guest_count,
    vendor_base_price, platform_token_rate, platform_token_amount,
    customer_total_amount, utr_number, vendor_phone_snapshot
  ) values (
    p_package_id, v_customer, v_agency, coalesce(v_title,'Agency tour package'),
    trim(p_customer_name), v_email, p_customer_phone, p_travel_date, p_guest_count,
    v_base, 0.1500, v_token, v_base + v_token, p_utr_number, v_vendor_phone
  )
  returning id into v_booking_id;

  return v_booking_id;
exception
  when unique_violation then
    raise exception 'This UTR has already been submitted. Check the number and try again.';
end;
$$;

revoke all on function private.submit_agency_package_utr_internal(bigint,text,text,date,integer,text)
  from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.submit_agency_package_utr_internal(bigint,text,text,date,integer,text)
  to authenticated;

-- Exposed RPC wrapper is SECURITY INVOKER; privileged work remains in the
-- non-exposed private schema and independently checks auth.uid().
create or replace function public.submit_agency_package_utr(
  p_package_id bigint,
  p_customer_name text,
  p_customer_phone text,
  p_travel_date date,
  p_guest_count integer,
  p_utr_number text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.submit_agency_package_utr_internal(
    p_package_id, p_customer_name, p_customer_phone,
    p_travel_date, p_guest_count, p_utr_number
  );
$$;

revoke all on function public.submit_agency_package_utr(bigint,text,text,date,integer,text)
  from public, anon;
grant execute on function public.submit_agency_package_utr(bigint,text,text,date,integer,text)
  to authenticated;

-- Audit every admin status decision. The allowlist is the sole authorization source.
create or replace function private.audit_agency_package_booking_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status is distinct from old.payment_status then
    if not public.is_toursetu_admin() then
      raise exception 'Only an active TourSetu admin can verify package UTRs';
    end if;
    if old.payment_status <> 'pending_verification' then
      raise exception 'Only pending UTR submissions can be verified';
    end if;
    if new.payment_status not in ('confirmed','rejected') then
      raise exception 'Invalid UTR verification decision';
    end if;
    new.verified_by := (select auth.uid());
    new.verified_at := now();
    new.updated_at := now();

    insert into public.toursetu_admin_audit_log
      (actor_user_id, action, entity_type, entity_id, details)
    values (
      (select auth.uid()),
      case when new.payment_status = 'confirmed' then 'agency_package_utr_confirmed' else 'agency_package_utr_rejected' end,
      'agency_package_booking',
      new.id::text,
      jsonb_build_object(
        'package_id', new.package_id,
        'utr_number', new.utr_number,
        'previous_status', old.payment_status,
        'new_status', new.payment_status,
        'verification_note', new.verification_note
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists agency_package_booking_audit on public.agency_package_bookings;
create trigger agency_package_booking_audit
  before update of payment_status on public.agency_package_bookings
  for each row execute function private.audit_agency_package_booking_change();

revoke all on function private.audit_agency_package_booking_change() from public, anon, authenticated;

-- Provision the already-existing Auth identity as the initial active admin.
insert into public.toursetu_admin_users(user_id)
select u.id
from auth.users u
where lower(u.email) = lower('manish66884@gmail.com')
on conflict (user_id) do nothing;

do $$
begin
  if not exists (
    select 1 from public.toursetu_admin_users a
    join auth.users u on u.id = a.user_id
    where lower(u.email) = lower('manish66884@gmail.com')
  ) then
    raise exception 'Admin account manish66884@gmail.com was not found in auth.users; provision it before applying this migration';
  end if;
end $$;

comment on table public.agency_package_bookings is
  'Manual UPI booking ledger exclusively for Agency tour packages; does not replace public.bookings or Hotel/Taxi payment flows.';
