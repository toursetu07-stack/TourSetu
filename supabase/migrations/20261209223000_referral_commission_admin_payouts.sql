-- Referral payout reporting and admin settlement controls.
-- Referral attribution is already captured by record_referral_login(); this migration
-- aligns reward calculations with the current 15% commission-on-top model.

alter table public.referral_rewards
  add column if not exists payout_reference text,
  add column if not exists payout_note text,
  add column if not exists paid_at timestamptz,
  add column if not exists paid_by uuid references auth.users(id) on delete set null,
  add column if not exists booking_id text generated always as (source_booking_id) stored,
  add column if not exists booking_amount numeric(12,2) generated always as (payment_amount) stored,
  add column if not exists referrer_commission_amount numeric(12,2) generated always as (referral_reward_amount) stored;

create or replace function public.create_referral_reward(
  p_source_type text,
  p_source_booking_id text,
  p_referred_user_id uuid,
  p_payment_amount numeric,
  p_platform_rate numeric
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_referrer_id uuid;
  v_booking_amount numeric(12,2) := 0;
  v_platform_rate numeric(8,6) := 0.15;
  v_platform_commission numeric(12,2) := 0;
  v_reward numeric(12,2) := 0;
begin
  if p_source_type not in ('agency_booking', 'hotel_booking') then
    raise exception 'Unsupported referral source type';
  end if;

  if p_referred_user_id is null or p_referred_user_id = auth.uid() then
    return;
  end if;

  select r.referrer_user_id
    into v_referrer_id
    from public.referrals r
   where r.referred_user_id = p_referred_user_id
   order by r.created_at asc
   limit 1;

  if v_referrer_id is null or v_referrer_id = p_referred_user_id then
    return;
  end if;

  if p_source_type = 'agency_booking' then
    select
      coalesce(nullif(b.platform_commission_base_amount, 0), b.total_price, p_payment_amount, 0),
      coalesce(b.platform_commission_amount,
        round(coalesce(nullif(b.platform_commission_base_amount, 0), b.total_price, p_payment_amount, 0) * 0.15, 2))
      into v_booking_amount, v_platform_commission
      from public.bookings b
     where b.id::text = p_source_booking_id
       and b.customer_id = p_referred_user_id;
    v_platform_rate := 0.15;
  else
    select
      coalesce(nullif(hb.hotel_base_amount, 0), hb.subtotal_amount, p_payment_amount, 0),
      coalesce(hb.platform_commission_rate, 0.15),
      coalesce(hb.platform_commission_amount,
        round(coalesce(nullif(hb.hotel_base_amount, 0), hb.subtotal_amount, p_payment_amount, 0)
          * coalesce(nullif(hb.platform_commission_rate, 0), 0.15), 2))
      into v_booking_amount, v_platform_rate, v_platform_commission
      from public.hotel_bookings hb
     where hb.id::text = p_source_booking_id
       and hb.customer_id = p_referred_user_id;
    if v_platform_rate <= 0 then v_platform_rate := 0.15; end if;
  end if;

  v_booking_amount := coalesce(v_booking_amount, 0);
  v_platform_commission := coalesce(v_platform_commission, 0);
  if v_booking_amount <= 0 or v_platform_commission <= 0 then
    return;
  end if;

  -- The referral share is 10% of TourSetu's 15% platform commission (1.5% of base).
  v_reward := round(v_platform_commission * 0.10, 2);

  insert into public.referral_rewards (
    referrer_user_id, referred_user_id, source_type, source_booking_id,
    payment_amount, platform_commission_rate, platform_commission_amount,
    referral_reward_rate, referral_reward_amount, status
  )
  values (
    v_referrer_id, p_referred_user_id, p_source_type, p_source_booking_id,
    v_booking_amount, v_platform_rate, v_platform_commission,
    0.10, v_reward, 'pending'
  )
  on conflict (source_type, source_booking_id) do nothing;
end;
$function$;


-- Capture the first-touch referral code at Auth signup, including accounts that
-- require email confirmation and therefore have no immediate client session.
create or replace function public.capture_signup_referral()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_code text;
  v_referrer_id uuid;
begin
  v_code := nullif(btrim(new.raw_user_meta_data ->> 'referral_code'), '');
  if v_code is null then
    return new;
  end if;

  select rc.user_id
    into v_referrer_id
    from public.referral_codes rc
   where upper(rc.code) = upper(v_code)
   limit 1;

  if v_referrer_id is null or v_referrer_id = new.id then
    return new;
  end if;

  insert into public.referrals (referral_code, referrer_user_id, referred_user_id, first_login_at)
  values (upper(v_code), v_referrer_id, new.id, now())
  on conflict (referred_user_id) do nothing;

  return new;
end;
$function$;

drop trigger if exists capture_signup_referral on auth.users;
create trigger capture_signup_referral
after insert on auth.users
for each row execute function public.capture_signup_referral();

revoke all on function public.capture_signup_referral() from public, anon, authenticated;

-- A dedicated, server-authorized read model. Auth user details are deliberately
-- exposed only after checking the database-backed TourSetu admin allow-list.
create or replace function public.get_admin_referral_payouts()
returns table (
  id uuid,
  referrer_user_id uuid,
  referrer_name text,
  referrer_phone text,
  referrer_email text,
  referred_user_id uuid,
  referred_name text,
  referred_email text,
  source_type text,
  source_booking_id text,
  booking_id text,
  booking_amount numeric,
  platform_commission_amount numeric,
  referral_reward_amount numeric,
  referrer_commission_amount numeric,
  status text,
  payout_reference text,
  payout_note text,
  created_at timestamptz,
  paid_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if auth.uid() is null or not exists (
    select 1 from public.toursetu_admin_users a where a.user_id = auth.uid()
  ) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  select
    rr.id,
    rr.referrer_user_id,
    coalesce(nullif(ru.raw_user_meta_data ->> 'full_name', ''),
             nullif(ru.raw_user_meta_data ->> 'name', ''),
             nullif(rp.company_name, ''),
             nullif(ru.email, ''),
             'TourSetu user')::text,
    coalesce(nullif(rp.phone, ''), nullif(ru.phone, ''),
             nullif(ru.raw_user_meta_data ->> 'phone', ''))::text,
    ru.email::text,
    rr.referred_user_id,
    coalesce(nullif(bu.raw_user_meta_data ->> 'full_name', ''),
             nullif(bu.raw_user_meta_data ->> 'name', ''),
             nullif(bp.company_name, ''),
             nullif(bu.email, ''),
             'TourSetu user')::text,
    bu.email::text,
    rr.source_type,
    rr.source_booking_id,
    rr.booking_id,
    rr.booking_amount,
    rr.platform_commission_amount,
    rr.referral_reward_amount,
    rr.referrer_commission_amount,
    rr.status,
    rr.payout_reference,
    rr.payout_note,
    rr.created_at,
    rr.paid_at
  from public.referral_rewards rr
  join auth.users ru on ru.id = rr.referrer_user_id
  join auth.users bu on bu.id = rr.referred_user_id
  left join public.profiles rp on rp.id = rr.referrer_user_id
  left join public.profiles bp on bp.id = rr.referred_user_id
  order by rr.created_at desc;
end;
$function$;

create or replace function public.mark_referral_payout_paid(
  p_reward_id uuid,
  p_payment_reference text default null,
  p_note text default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_admin_id uuid := auth.uid();
begin
  if v_admin_id is null or not exists (
    select 1 from public.toursetu_admin_users a where a.user_id = v_admin_id
  ) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  update public.referral_rewards
     set status = 'paid',
         payout_reference = nullif(left(btrim(coalesce(p_payment_reference, '')), 120), ''),
         payout_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
         paid_at = now(),
         paid_by = v_admin_id
   where id = p_reward_id
     and status = 'pending';

  if not found then
    raise exception 'Referral payout was not found or is no longer pending';
  end if;
end;
$function$;

revoke all on function public.create_referral_reward(text, text, uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.get_admin_referral_payouts() from public, anon;
revoke all on function public.mark_referral_payout_paid(uuid, text, text) from public, anon;
grant execute on function public.get_admin_referral_payouts() to authenticated;
grant execute on function public.mark_referral_payout_paid(uuid, text, text) to authenticated;
