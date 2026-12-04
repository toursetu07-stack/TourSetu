-- Native Web Push endpoint and encryption keys; legacy OneSignal rows remain readable.
alter table public.user_push_subscriptions
  add column if not exists endpoint text,
  add column if not exists p256dh text,
  add column if not exists auth text;
create index if not exists user_push_subscriptions_webpush_user_idx
  on public.user_push_subscriptions(user_id) where provider='webpush';
