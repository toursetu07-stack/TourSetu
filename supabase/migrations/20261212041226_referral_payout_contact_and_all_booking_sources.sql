-- Referral payout contact and commission attribution for Agency, Hotel and Taxi bookings.
alter table public.profiles add column if not exists referral_payout_phone text;
alter table public.profiles drop constraint if exists profiles_referral_payout_phone_check;
alter table public.profiles add constraint profiles_referral_payout_phone_check check (referral_payout_phone is null or referral_payout_phone ~ '^[6-9][0-9]{9}$');
alter table public.referral_rewards add column if not exists referrer_name text, add column if not exists referrer_email text, add column if not exists referrer_role text, add column if not exists referrer_payout_phone text, add column if not exists referred_name text, add column if not exists referred_email text;
alter table public.referral_rewards drop constraint if exists referral_rewards_source_type_check;
alter table public.referral_rewards add constraint referral_rewards_source_type_check check (source_type = any (array['agency_booking'::text,'agency_package_booking'::text,'hotel_booking'::text,'driver_booking'::text]));

-- Preserve existing referral attribution while filling the newly added snapshots.
update public.referral_rewards rr
set referrer_name=coalesce(rr.referrer_name,(select coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),nullif(p.company_name,''),u.email) from auth.users u left join public.profiles p on p.id=u.id where u.id=rr.referrer_user_id)),
    referrer_email=coalesce(rr.referrer_email,(select u.email from auth.users u where u.id=rr.referrer_user_id)),
    referrer_role=coalesce(rr.referrer_role,(select p.role from public.profiles p where p.id=rr.referrer_user_id)),
    referrer_payout_phone=coalesce(rr.referrer_payout_phone,(select p.referral_payout_phone from public.profiles p where p.id=rr.referrer_user_id)),
    referred_name=coalesce(rr.referred_name,(select coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),nullif(p.company_name,''),u.email) from auth.users u left join public.profiles p on p.id=u.id where u.id=rr.referred_user_id)),
    referred_email=coalesce(rr.referred_email,(select u.email from auth.users u where u.id=rr.referred_user_id));

create or replace function public.create_referral_reward(p_source_type text,p_source_booking_id text,p_referred_user_id uuid,p_payment_amount numeric,p_platform_rate numeric)
returns void language plpgsql security definer set search_path='pg_catalog','public','auth' as $$
declare v_referrer_id uuid; v_booking_amount numeric(12,2):=0; v_platform_rate numeric(8,6):=0.15; v_platform_commission numeric(12,2):=0; v_reward numeric(12,2):=0; v_referrer_name text; v_referrer_email text; v_referrer_role text; v_referrer_phone text; v_referred_name text; v_referred_email text;
begin
 if p_source_type not in ('agency_booking','agency_package_booking','hotel_booking','driver_booking') then raise exception 'Unsupported referral source type'; end if;
 if p_referred_user_id is null then return; end if;
 select r.referrer_user_id into v_referrer_id from public.referrals r where r.referred_user_id=p_referred_user_id order by r.created_at asc limit 1;
 if v_referrer_id is null or v_referrer_id=p_referred_user_id then return; end if;
 if p_source_type='agency_booking' then
  select coalesce(nullif(b.customer_paid_amount,0),b.total_price,p_payment_amount,0),coalesce(b.platform_commission_amount,round(coalesce(nullif(b.platform_commission_base_amount,0),b.total_price,p_payment_amount,0)*0.15,2)) into v_booking_amount,v_platform_commission from public.bookings b where b.id::text=p_source_booking_id and b.customer_id=p_referred_user_id;
  v_platform_rate:=0.15;
 elsif p_source_type='agency_package_booking' then
  select apb.customer_total_amount,apb.platform_token_rate,apb.platform_token_amount into v_booking_amount,v_platform_rate,v_platform_commission from public.agency_package_bookings apb where apb.id::text=p_source_booking_id and apb.customer_id=p_referred_user_id and apb.payment_status='confirmed';
 elsif p_source_type='hotel_booking' then
  select hb.customer_total_amount,coalesce(hb.platform_commission_rate,0.15),hb.platform_commission_amount into v_booking_amount,v_platform_rate,v_platform_commission from public.hotel_bookings hb where hb.id::text=p_source_booking_id and hb.customer_id=p_referred_user_id and hb.manual_upi_status='paid';
 else
  select dsr.customer_total_amount,dsr.platform_commission_rate,dsr.platform_commission_amount into v_booking_amount,v_platform_rate,v_platform_commission from public.driver_service_requests dsr where dsr.id::text=p_source_booking_id and dsr.customer_id=p_referred_user_id and dsr.utr_status='paid';
 end if;
 v_booking_amount:=coalesce(v_booking_amount,0); v_platform_commission:=coalesce(v_platform_commission,0);
 if v_booking_amount<=0 or v_platform_commission<=0 then return; end if;
 if v_platform_rate is null or v_platform_rate<=0 then v_platform_rate:=0.15; end if;
 v_reward:=round(v_platform_commission*0.10,2);
 select coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),nullif(p.company_name,''),u.email,'TourSetu user'),u.email,p.role,p.referral_payout_phone into v_referrer_name,v_referrer_email,v_referrer_role,v_referrer_phone from auth.users u left join public.profiles p on p.id=u.id where u.id=v_referrer_id;
 select coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),nullif(p.company_name,''),u.email,'TourSetu user'),u.email into v_referred_name,v_referred_email from auth.users u left join public.profiles p on p.id=u.id where u.id=p_referred_user_id;
 insert into public.referral_rewards(referrer_user_id,referred_user_id,source_type,source_booking_id,payment_amount,platform_commission_rate,platform_commission_amount,referral_reward_rate,referral_reward_amount,status,referrer_name,referrer_email,referrer_role,referrer_payout_phone,referred_name,referred_email)
 values(v_referrer_id,p_referred_user_id,p_source_type,p_source_booking_id,v_booking_amount,v_platform_rate,v_platform_commission,0.10,v_reward,'pending',v_referrer_name,v_referrer_email,v_referrer_role,v_referrer_phone,v_referred_name,v_referred_email)
 on conflict(source_type,source_booking_id) do nothing;
end; $$;

create or replace function public.trg_agency_package_referral_reward() returns trigger language plpgsql security definer set search_path='pg_catalog','public' as $$
begin
 if new.payment_status='confirmed' and coalesce(old.payment_status,'')<>'confirmed' then perform public.create_referral_reward('agency_package_booking',new.id::text,new.customer_id,new.vendor_base_price,new.platform_token_rate); end if;
 return new;
end; $$;
drop trigger if exists agency_package_referral_reward_trigger on public.agency_package_bookings;
create trigger agency_package_referral_reward_trigger after update of payment_status on public.agency_package_bookings for each row execute function public.trg_agency_package_referral_reward();

create or replace function public.trg_driver_referral_reward() returns trigger language plpgsql security definer set search_path='pg_catalog','public' as $$
begin
 if new.utr_status='paid' and coalesce(old.utr_status,'')<>'paid' then perform public.create_referral_reward('driver_booking',new.id::text,new.customer_id,coalesce(new.driver_base_amount,0),coalesce(new.platform_commission_rate,0.15)); end if;
 return new;
end; $$;
drop trigger if exists driver_referral_reward_trigger on public.driver_service_requests;
create trigger driver_referral_reward_trigger after update of utr_status on public.driver_service_requests for each row execute function public.trg_driver_referral_reward();

drop function if exists public.get_admin_referral_payouts();
create function public.get_admin_referral_payouts() returns table(id uuid,referrer_user_id uuid,referrer_name text,referrer_phone text,referrer_email text,referrer_role text,referrer_payout_phone text,referred_user_id uuid,referred_name text,referred_email text,source_type text,source_booking_id text,booking_id text,booking_amount numeric,platform_commission_amount numeric,referral_reward_amount numeric,referrer_commission_amount numeric,status text,payout_reference text,payout_note text,created_at timestamptz,paid_at timestamptz)
language plpgsql security definer set search_path='pg_catalog','public','auth' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.toursetu_admin_users a where a.user_id=auth.uid()) then raise exception 'Admin access required' using errcode='42501'; end if;
 return query select rr.id,rr.referrer_user_id,coalesce(nullif(rr.referrer_name,''),nullif(ru.raw_user_meta_data->>'full_name',''),nullif(ru.raw_user_meta_data->>'name',''),nullif(rp.company_name,''),ru.email,'TourSetu user')::text,coalesce(nullif(rp.phone,''),nullif(ru.phone,''),nullif(ru.raw_user_meta_data->>'phone',''))::text,coalesce(rr.referrer_email,ru.email)::text,coalesce(rr.referrer_role,rp.role)::text,coalesce(nullif(rp.referral_payout_phone,''),nullif(rr.referrer_payout_phone,''))::text,rr.referred_user_id,coalesce(nullif(rr.referred_name,''),nullif(bu.raw_user_meta_data->>'full_name',''),nullif(bu.raw_user_meta_data->>'name',''),nullif(bp.company_name,''),bu.email,'TourSetu user')::text,coalesce(rr.referred_email,bu.email)::text,rr.source_type,rr.source_booking_id,coalesce(rr.booking_id,rr.source_booking_id),coalesce(rr.booking_amount,rr.payment_amount),rr.platform_commission_amount,rr.referral_reward_amount,rr.referrer_commission_amount,rr.status,rr.payout_reference,rr.payout_note,rr.created_at,rr.paid_at from public.referral_rewards rr join auth.users ru on ru.id=rr.referrer_user_id join auth.users bu on bu.id=rr.referred_user_id left join public.profiles rp on rp.id=rr.referrer_user_id left join public.profiles bp on bp.id=rr.referred_user_id order by rr.created_at desc;
end; $$;
grant execute on function public.get_admin_referral_payouts() to authenticated;


-- Backfill already-paid eligible bookings; the unique source key makes this safe to rerun.
do $
declare r record;
begin
 for r in select b.id,b.customer_id,b.customer_paid_amount from public.bookings b
          where b.status='completed' and exists(select 1 from public.referrals x where x.referred_user_id=b.customer_id)
 loop perform public.create_referral_reward('agency_booking',r.id::text,r.customer_id,r.customer_paid_amount,0.15); end loop;
 for r in select b.id,b.customer_id,b.vendor_base_price,b.platform_token_rate from public.agency_package_bookings b
          where b.payment_status='confirmed' and exists(select 1 from public.referrals x where x.referred_user_id=b.customer_id)
 loop perform public.create_referral_reward('agency_package_booking',r.id::text,r.customer_id,r.vendor_base_price,r.platform_token_rate); end loop;
 for r in select b.id,b.customer_id,b.hotel_base_amount,b.platform_commission_rate from public.hotel_bookings b
          where b.manual_upi_status='paid' and exists(select 1 from public.referrals x where x.referred_user_id=b.customer_id)
 loop perform public.create_referral_reward('hotel_booking',r.id::text,r.customer_id,r.hotel_base_amount,r.platform_commission_rate); end loop;
 for r in select b.id,b.customer_id,b.driver_base_amount,b.platform_commission_rate from public.driver_service_requests b
          where b.utr_status='paid' and exists(select 1 from public.referrals x where x.referred_user_id=b.customer_id)
 loop perform public.create_referral_reward('driver_booking',r.id::text,r.customer_id,r.driver_base_amount,r.platform_commission_rate); end loop;
end $;

revoke all on function public.create_referral_reward(text,text,uuid,numeric,numeric) from public, anon, authenticated;

revoke all on function public.get_admin_referral_payouts() from public, anon;
grant execute on function public.get_admin_referral_payouts() to authenticated;
revoke all on function public.trg_agency_package_referral_reward() from public, anon, authenticated;
revoke all on function public.trg_driver_referral_reward() from public, anon, authenticated;
