-- Repair authenticated access to referral payout contact data.
-- Profiles remains owner-scoped; admin payout access stays behind the allowlisted RPC.

alter table public.profiles
  add column if not exists referral_payout_phone text,
  add column if not exists updated_at timestamptz default now();

alter table public.profiles
  drop constraint if exists profiles_referral_payout_phone_check;
alter table public.profiles
  add constraint profiles_referral_payout_phone_check
  check (referral_payout_phone is null or referral_payout_phone ~ '^[6-9][0-9]{9}$');

alter table public.profiles enable row level security;

-- Keep ordinary users limited to their own profile row.
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Table grants are separate from RLS policies. No DELETE is granted.
grant select, insert, update on table public.profiles to authenticated;

-- Referral tables remain read-only to authenticated users; writes stay inside
-- the existing guarded database functions/triggers.
grant select on table public.referrals, public.referral_codes, public.referral_rewards to authenticated;

-- Admin-only read model: latest profile value first, then Auth metadata fallback,
-- then the referral-reward snapshot for legacy referrals.
create or replace function public.get_admin_referral_payouts()
returns table(
  id uuid,
  referrer_user_id uuid,
  referrer_name text,
  referrer_phone text,
  referrer_email text,
  referrer_role text,
  referrer_payout_phone text,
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
    coalesce(nullif(rr.referrer_name, ''), nullif(ru.raw_user_meta_data ->> 'full_name', ''),
      nullif(ru.raw_user_meta_data ->> 'name', ''), nullif(rp.company_name, ''), ru.email, 'TourSetu user')::text,
    coalesce(nullif(rp.phone, ''), nullif(ru.phone, ''), nullif(ru.raw_user_meta_data ->> 'phone', ''))::text,
    coalesce(rr.referrer_email, ru.email)::text,
    coalesce(rr.referrer_role, rp.role)::text,
    coalesce(nullif(rp.referral_payout_phone, ''),
      nullif(ru.raw_user_meta_data ->> 'referral_payout_phone', ''),
      nullif(rr.referrer_payout_phone, ''))::text,
    rr.referred_user_id,
    coalesce(nullif(rr.referred_name, ''), nullif(bu.raw_user_meta_data ->> 'full_name', ''),
      nullif(bu.raw_user_meta_data ->> 'name', ''), nullif(bp.company_name, ''), bu.email, 'TourSetu user')::text,
    coalesce(rr.referred_email, bu.email)::text,
    rr.source_type,
    rr.source_booking_id,
    coalesce(rr.booking_id, rr.source_booking_id),
    coalesce(rr.booking_amount, rr.payment_amount),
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

revoke all on function public.get_admin_referral_payouts() from public, anon;
grant execute on function public.get_admin_referral_payouts() to authenticated;
