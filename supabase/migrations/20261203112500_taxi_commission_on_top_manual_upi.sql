-- Independent taxi commission-on-top and secure manual UPI verification.
alter table public.driver_service_requests
  add column if not exists driver_base_amount numeric(12,2),
  add column if not exists platform_commission_rate numeric(6,4) not null default 0.1500,
  add column if not exists platform_commission_amount numeric(12,2),
  add column if not exists customer_total_amount numeric(12,2),
  add column if not exists utr_number text,
  add column if not exists utr_status text not null default 'not_submitted',
  add column if not exists utr_verification_note text,
  add column if not exists utr_verified_by uuid,
  add column if not exists utr_verified_at timestamptz,
  add column if not exists driver_fare_confirmed_at timestamptz;

alter table public.driver_service_requests
  drop constraint if exists driver_service_requests_utr_status_check;
alter table public.driver_service_requests
  add constraint driver_service_requests_utr_status_check
  check (utr_status in ('not_submitted','pending_verification','paid','rejected'));

create unique index if not exists driver_service_requests_utr_number_unique
  on public.driver_service_requests(utr_number) where utr_number is not null;
create index if not exists driver_service_requests_utr_status_created_idx
  on public.driver_service_requests(utr_status,created_at desc);

create table if not exists private.driver_service_request_utr_audit (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.driver_service_requests(id) on delete cascade,
  admin_user_id uuid not null,
  old_status text not null,
  new_status text not null,
  note text,
  created_at timestamptz not null default now()
);
alter table private.driver_service_request_utr_audit enable row level security;
revoke all on private.driver_service_request_utr_audit from public,anon,authenticated;
grant all on private.driver_service_request_utr_audit to service_role;

create or replace function public.confirm_driver_service_request_fare(
  p_request_id uuid,
  p_base_amount numeric,
  p_driver_phone text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver_id uuid;
  v_amount numeric(12,2);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_base_amount is null or p_base_amount <= 0 or p_base_amount > 10000000 then
    raise exception 'Enter a valid final trip base fare';
  end if;
  if p_driver_phone is null
     or length(regexp_replace(p_driver_phone,'[^0-9]','','g')) not between 7 and 15 then
    raise exception 'Enter a valid driver WhatsApp number';
  end if;
  v_amount := round(p_base_amount,2);
  select driver_id into v_driver_id
    from public.driver_service_requests
   where id=p_request_id and driver_id=auth.uid() and status='pending'
   for update;
  if not found then raise exception 'This taxi request is no longer pending or does not belong to this driver'; end if;

  update public.driver_service_requests
     set status='approved',
         driver_base_amount=v_amount,
         platform_commission_rate=0.1500,
         platform_commission_amount=round(v_amount*0.15,2),
         customer_total_amount=v_amount+round(v_amount*0.15,2),
         driver_fare_confirmed_at=now(),
         payment_status='unpaid',
         utr_status='not_submitted',
         utr_number=null,
         utr_verification_note=null
   where id=p_request_id;

  insert into public.driver_service_request_contacts(request_id,driver_phone)
  values(p_request_id,btrim(p_driver_phone))
  on conflict(request_id) do update
    set driver_phone=excluded.driver_phone,updated_at=now();
end;
$$;

create or replace function public.submit_driver_service_request_utr(
  p_request_id uuid,
  p_utr_number text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.driver_service_requests%rowtype;
  v_utr text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  v_utr := btrim(coalesce(p_utr_number,''));
  if v_utr !~ '^[0-9]{12}$' then raise exception 'Enter the exact 12-digit UTR'; end if;

  select * into v_request
    from public.driver_service_requests
   where id=p_request_id and customer_id=auth.uid()
   for update;
  if not found then raise exception 'Taxi request not found'; end if;
  if v_request.status <> 'approved' or v_request.driver_base_amount is null
     or v_request.platform_commission_amount is null then
    raise exception 'Wait for the driver to confirm the final fare before payment';
  end if;
  if v_request.utr_status='pending_verification' or v_request.payment_status='paid' then
    raise exception 'A UTR has already been submitted or verified for this request';
  end if;
  if v_request.utr_status not in ('not_submitted','rejected') then
    raise exception 'This taxi payment is not eligible for another UTR';
  end if;

  insert into private.manual_upi_utr_registry(utr_number,source_type,source_id)
  values(v_utr,'taxi_request',p_request_id);

  update public.driver_service_requests
     set utr_number=v_utr,
         utr_status='pending_verification',
         payment_status='pending',
         utr_verification_note=null
   where id=p_request_id;
  return p_request_id;
exception
  when unique_violation then
    raise exception 'This UTR has already been used for another TourSetu payment';
end;
$$;

create or replace function public.verify_driver_service_request_utr(
  p_request_id uuid,
  p_decision text,
  p_note text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_old text;
begin
  if v_admin is null or not exists (
    select 1 from public.toursetu_admin_users a where a.user_id=v_admin
  ) then raise exception 'Admin access required'; end if;
  if p_decision not in ('paid','rejected') then raise exception 'Unsupported UTR decision'; end if;

  select utr_status into v_old
    from public.driver_service_requests
   where id=p_request_id and utr_status='pending_verification'
   for update;
  if not found then raise exception 'No pending taxi UTR was found'; end if;

  update public.driver_service_requests
     set utr_status=p_decision,
         payment_status=case when p_decision='paid' then 'paid' else 'failed' end,
         utr_verification_note=nullif(btrim(p_note),''),
         utr_verified_by=v_admin,
         utr_verified_at=now()
   where id=p_request_id;

  insert into private.driver_service_request_utr_audit(request_id,admin_user_id,old_status,new_status,note)
  values(p_request_id,v_admin,v_old,p_decision,nullif(btrim(p_note),'' ));
end;
$$;

create or replace function public.get_driver_service_request_admin_contacts(p_request_id uuid)
returns table(customer_phone text,driver_phone text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.toursetu_admin_users a where a.user_id=auth.uid()
  ) then raise exception 'Admin access required'; end if;
  return query
    select c.customer_phone,c.driver_phone
      from public.driver_service_request_contacts c
     where c.request_id=p_request_id;
end;
$$;

revoke all on function public.confirm_driver_service_request_fare(uuid,numeric,text) from public,anon;
grant execute on function public.confirm_driver_service_request_fare(uuid,numeric,text) to authenticated;
revoke all on function public.submit_driver_service_request_utr(uuid,text) from public,anon;
grant execute on function public.submit_driver_service_request_utr(uuid,text) to authenticated;
revoke all on function public.verify_driver_service_request_utr(uuid,text,text) from public,anon,authenticated;
grant execute on function public.verify_driver_service_request_utr(uuid,text,text) to authenticated;
revoke all on function public.get_driver_service_request_admin_contacts(uuid) from public,anon;
grant execute on function public.get_driver_service_request_admin_contacts(uuid) to authenticated;
