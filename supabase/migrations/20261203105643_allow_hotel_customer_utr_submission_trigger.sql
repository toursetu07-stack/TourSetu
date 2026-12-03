-- The UTR submission RPC may move a booking from not_submitted/rejected to
-- pending_verification. All paid/rejected decisions remain admin-only.
create or replace function private.guard_hotel_manual_upi_verification()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.manual_upi_status is distinct from old.manual_upi_status then
  if current_setting('toursetu.hotel_utr_submit',true)='on' then
   if (select auth.uid()) is distinct from old.customer_id or old.manual_upi_status not in ('not_submitted','rejected')
    or new.manual_upi_status<>'pending_verification' or new.utr_number !~ '^[0-9]{12}$'
   then raise exception 'Invalid customer hotel UTR submission'; end if;
   return new;
  end if;
  if not public.is_toursetu_admin() then raise exception 'Only an active TourSetu admin can verify hotel UTRs'; end if;
  if old.manual_upi_status<>'pending_verification' or new.manual_upi_status not in ('paid','rejected')
  then raise exception 'Only pending hotel UTR submissions can be verified'; end if;
  new.utr_verified_by:=(select auth.uid()); new.utr_verified_at:=now();
  insert into public.toursetu_admin_audit_log(actor_user_id,action,entity_type,entity_id,details)
  values((select auth.uid()),case when new.manual_upi_status='paid' then 'hotel_manual_upi_confirmed' else 'hotel_manual_upi_rejected' end,
   'hotel_booking',new.id::text,jsonb_build_object('utr_number',new.utr_number,'previous_status',old.manual_upi_status,
   'new_status',new.manual_upi_status,'verification_note',new.utr_verification_note,'hotel_base_amount',new.hotel_base_amount,
   'platform_commission_amount',new.platform_commission_amount,'customer_total_amount',new.customer_total_amount));
 end if;
 return new;
end $$;