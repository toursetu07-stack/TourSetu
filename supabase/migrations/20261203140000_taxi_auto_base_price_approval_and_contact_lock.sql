-- Auto-approve independent taxi requests using the exact customer-visible listed trip price.
-- The listed value is the full driver base; never multiply by distance.
create or replace function public.respond_to_driver_service_request(p_request_id uuid,p_status text,p_driver_phone text default null)
returns void language plpgsql security definer set search_path to 'pg_catalog','public'
as $$
declare v_trip_details jsonb;v_base_amount numeric(12,2);
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if p_status is null or p_status not in ('approved','denied') then raise exception 'Unsupported driver response';end if;
 if p_status='approved' then
  if p_driver_phone is null or length(regexp_replace(p_driver_phone,'[^0-9]','','g')) not between 7 and 15 then raise exception 'Enter a valid driver WhatsApp number';end if;
  select r.trip_details into v_trip_details from public.driver_service_requests r
   where r.id=p_request_id and r.driver_id=auth.uid() and r.status in ('pending','approved') and r.driver_base_amount is null for update;
  if not found then raise exception 'This request is no longer pending or awaiting automatic price setup, or does not belong to this driver';end if;
  v_base_amount:=round(coalesce(nullif(v_trip_details->>'fixed_package_price','')::numeric,nullif(v_trip_details->>'fare_estimate','')::numeric,nullif(v_trip_details->>'price_per_km','')::numeric),2);
  if v_base_amount is null or v_base_amount<=0 or v_base_amount>10000000 then raise exception 'This taxi listing has no valid customer-visible trip price';end if;
  update public.driver_service_requests set status='approved',driver_response_at=now(),driver_base_amount=v_base_amount,
   platform_commission_rate=0.1500,platform_commission_amount=round(v_base_amount*0.15,2),
   customer_total_amount=v_base_amount+round(v_base_amount*0.15,2),driver_fare_confirmed_at=now(),
   payment_status='unpaid',utr_status='not_submitted',utr_number=null,utr_verification_note=null where id=p_request_id;
  insert into public.driver_service_request_contacts(request_id,driver_phone) values(p_request_id,btrim(p_driver_phone))
   on conflict(request_id) do update set driver_phone=excluded.driver_phone,updated_at=now();
 else
  update public.driver_service_requests set status='denied',driver_response_at=now()
   where id=p_request_id and driver_id=auth.uid() and status='pending';
  if not found then raise exception 'This request is no longer pending or does not belong to this driver';end if;
 end if;
end;
$$;

-- Backward-compatible RPC: ignore any legacy client-supplied amount.
create or replace function public.confirm_driver_service_request_fare(p_request_id uuid,p_base_amount numeric,p_driver_phone text)
returns void language plpgsql security definer set search_path to 'pg_catalog','public'
as $$ begin perform public.respond_to_driver_service_request(p_request_id,'approved',p_driver_phone);end; $$;

-- Reveal both parties' numbers only after admin verification marks the UTR paid.
create or replace function public.get_driver_service_request_contacts(p_request_id uuid)
returns table(is_shared boolean,customer_phone text,driver_phone text)
language plpgsql security definer set search_path to 'pg_catalog','public'
as $$
declare v_payment_status text;v_utr_status text;v_customer_phone text;v_driver_phone text;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 perform 1 from public.driver_service_requests r where r.id=p_request_id and (r.customer_id=auth.uid() or r.driver_id=auth.uid());
 if not found then return;end if;
 select r.payment_status,r.utr_status into v_payment_status,v_utr_status from public.driver_service_requests r where r.id=p_request_id;
 if v_payment_status='paid' and v_utr_status='paid' then
  select c.customer_phone,c.driver_phone into v_customer_phone,v_driver_phone from public.driver_service_request_contacts c where c.request_id=p_request_id;
  if nullif(btrim(v_customer_phone),'') is not null and nullif(btrim(v_driver_phone),'') is not null then return query select true,v_customer_phone,v_driver_phone;return;end if;
 end if;
 return query select false,null::text,null::text;
end;
$$;

revoke all on function public.respond_to_driver_service_request(uuid,text,text) from public,anon;
grant execute on function public.respond_to_driver_service_request(uuid,text,text) to authenticated;
revoke all on function public.confirm_driver_service_request_fare(uuid,numeric,text) from public,anon;
grant execute on function public.confirm_driver_service_request_fare(uuid,numeric,text) to authenticated;
revoke all on function public.get_driver_service_request_contacts(uuid) from public,anon;
grant execute on function public.get_driver_service_request_contacts(uuid) to authenticated;
