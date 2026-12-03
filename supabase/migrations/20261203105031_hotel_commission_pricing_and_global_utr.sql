-- Hotel base + 15% platform commission and one cross-marketplace UTR registry.
alter table public.hotel_bookings
 add column if not exists hotel_base_amount numeric(12,2),
 add column if not exists platform_commission_rate numeric(5,4) not null default 0.1500,
 add column if not exists platform_commission_amount numeric(12,2),
 add column if not exists customer_total_amount numeric(12,2),
 add column if not exists vendor_balance_amount numeric(12,2),
 add column if not exists utr_number text,
 add column if not exists manual_upi_status text not null default 'not_submitted',
 add column if not exists utr_verification_note text,
 add column if not exists utr_verified_by uuid references auth.users(id),
 add column if not exists utr_verified_at timestamptz;

alter table public.hotel_bookings disable trigger guard_hotel_booking_mutation;
update public.hotel_bookings
set hotel_base_amount=round(coalesce(subtotal_amount,price_per_night*rooms_booked*total_nights),2),
 platform_commission_rate=0.1500,
 platform_commission_amount=round(coalesce(subtotal_amount,price_per_night*rooms_booked*total_nights)*0.15,2),
 customer_total_amount=round(coalesce(subtotal_amount,price_per_night*rooms_booked*total_nights)*1.15,2),
 vendor_balance_amount=round(coalesce(subtotal_amount,price_per_night*rooms_booked*total_nights),2),
 gateway_fee=0,
 service_fee=round(coalesce(subtotal_amount,price_per_night*rooms_booked*total_nights)*0.15,2),
 total_amount=round(coalesce(subtotal_amount,price_per_night*rooms_booked*total_nights)*1.15,2);
alter table public.hotel_bookings enable trigger guard_hotel_booking_mutation;

alter table public.hotel_bookings
 alter column hotel_base_amount set not null,
 alter column platform_commission_amount set not null,
 alter column customer_total_amount set not null,
 alter column vendor_balance_amount set not null,
 add constraint hotel_bookings_commission_rate_check check(platform_commission_rate=0.1500),
 add constraint hotel_bookings_commission_amount_check check(platform_commission_amount=round(hotel_base_amount*0.15,2)),
 add constraint hotel_bookings_customer_total_check check(customer_total_amount=round(hotel_base_amount+platform_commission_amount,2)),
 add constraint hotel_bookings_vendor_balance_check check(vendor_balance_amount=hotel_base_amount),
 add constraint hotel_bookings_utr_format_check check(utr_number is null or utr_number ~ '^[0-9]{12}$'),
 add constraint hotel_bookings_manual_upi_status_check check(manual_upi_status in ('not_submitted','pending_verification','paid','rejected'));

comment on column public.hotel_bookings.hotel_base_amount is '100% hotel owner base price payable directly at check-in.';
comment on column public.hotel_bookings.platform_commission_amount is '15% TourSetu platform commission payable upfront by manual UPI.';
comment on column public.hotel_bookings.customer_total_amount is 'Hotel base plus 15% TourSetu platform commission.';
comment on column public.hotel_bookings.vendor_balance_amount is '100% hotel base payable directly to the hotel at check-in.';

create table if not exists private.manual_upi_utr_registry(
 utr_number text primary key check(utr_number ~ '^[0-9]{12}$'),
 source_type text not null check(source_type in ('agency_package','hotel_booking')),
 source_id uuid not null,
 created_at timestamptz not null default now()
);
alter table private.manual_upi_utr_registry enable row level security;
revoke all on table private.manual_upi_utr_registry from public,anon,authenticated;
grant all on table private.manual_upi_utr_registry to service_role;

insert into private.manual_upi_utr_registry(utr_number,source_type,source_id)
select utr_number,'agency_package',id from public.agency_package_bookings
where utr_number ~ '^[0-9]{12}$' on conflict(utr_number) do nothing;

create or replace function private.register_manual_upi_utr()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_source_type text;
begin
 if new.utr_number is null or new.utr_number='' then return new; end if;
 if new.utr_number !~ '^[0-9]{12}$' then raise exception 'UTR must contain exactly 12 digits'; end if;
 if tg_table_name='agency_package_bookings' then v_source_type:='agency_package';
 elsif tg_table_name='hotel_bookings' then v_source_type:='hotel_booking';
 else raise exception 'Unsupported manual UPI UTR source'; end if;
 insert into private.manual_upi_utr_registry(utr_number,source_type,source_id) values(new.utr_number,v_source_type,new.id);
 return new;
exception when unique_violation then raise exception 'This UTR has already been submitted for another TourSetu booking.';
end $$;
revoke all on function private.register_manual_upi_utr() from public,anon,authenticated;
drop trigger if exists agency_package_global_utr_registry on public.agency_package_bookings;
create trigger agency_package_global_utr_registry before insert on public.agency_package_bookings
for each row execute function private.register_manual_upi_utr();
drop trigger if exists hotel_booking_global_utr_registry on public.hotel_bookings;
create trigger hotel_booking_global_utr_registry before update of utr_number on public.hotel_bookings
for each row when(old.utr_number is distinct from new.utr_number and new.utr_number is not null)
execute function private.register_manual_upi_utr();