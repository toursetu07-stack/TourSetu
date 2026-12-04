-- Persist explicit per-user push consent independently of device subscriptions.
create table if not exists public.user_push_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  consent_status text not null default 'not_enabled'
    check (consent_status in ('enabled','denied','not_enabled')),
  updated_at timestamptz not null default now()
);
alter table public.user_push_preferences enable row level security;
revoke all on public.user_push_preferences from public, anon;
grant select, insert, update on public.user_push_preferences to authenticated;
drop policy if exists "Users read their own push preference" on public.user_push_preferences;
create policy "Users read their own push preference"
  on public.user_push_preferences for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users manage their own push preference" on public.user_push_preferences;
create policy "Users manage their own push preference"
  on public.user_push_preferences for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant all on public.user_push_preferences to service_role;
