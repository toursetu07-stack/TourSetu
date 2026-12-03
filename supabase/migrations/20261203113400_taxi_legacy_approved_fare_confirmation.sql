-- Allow legacy approved taxi requests with no locked fare to receive a driver confirmation.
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
  perform 1 from public.driver_service_requests
   where id=p_request_id
     and driver_id=auth.uid()
     and status in ('pending','approved')
     and driver_base_amount is null
   for update;
  if not found then raise exception 'This taxi request is no longer awaiting fare confirmation or does not belong to this driver'; end if;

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

revoke all on function public.confirm_driver_service_request_fare(uuid,numeric,text) from public,anon;
grant execute on function public.confirm_driver_service_request_fare(uuid,numeric,text) to authenticated;
