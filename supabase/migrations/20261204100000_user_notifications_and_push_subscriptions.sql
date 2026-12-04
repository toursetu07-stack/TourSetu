-- User-owned browser push registrations and server-authored in-app notification inbox.
create table if not exists public.user_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'onesignal' check (provider in ('onesignal')),
  subscription_id text not null,
  subscription_token text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, subscription_id)
);
create index if not exists user_push_subscriptions_user_id_idx on public.user_push_subscriptions(user_id);
alter table public.user_push_subscriptions enable row level security;
revoke all on public.user_push_subscriptions from public, anon;
grant select, insert, update, delete on public.user_push_subscriptions to authenticated;
drop policy if exists "Users manage their own push subscriptions" on public.user_push_subscriptions;
create policy "Users manage their own push subscriptions" on public.user_push_subscriptions for all to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text,
  title text not null,
  body text not null,
  target_url text not null default '/signin',
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_created_idx on public.user_notifications(user_id, created_at desc);
create unique index if not exists user_notifications_event_user_unique on public.user_notifications(user_id, event_key) where event_key is not null;
alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from public, anon;
grant select on public.user_notifications to authenticated;
grant update(read_at) on public.user_notifications to authenticated;
drop policy if exists "Users read their own notifications" on public.user_notifications;
create policy "Users read their own notifications" on public.user_notifications for select to authenticated
using ((select auth.uid()) = user_id);
drop policy if exists "Users mark their own notifications read" on public.user_notifications;
create policy "Users mark their own notifications read" on public.user_notifications for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke insert, delete on public.user_notifications from authenticated;
grant all on public.user_notifications to service_role;
grant all on public.user_push_subscriptions to service_role;

-- Enable realtime delivery for the authenticated inbox when the publication exists.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'user_notifications'
     ) then
    execute 'alter publication supabase_realtime add table public.user_notifications';
  end if;
end;
$$;
