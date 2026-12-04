-- Permit native browser Web Push provider identifiers while preserving legacy OneSignal rows.
alter table public.user_push_subscriptions
  drop constraint if exists user_push_subscriptions_provider_check;

alter table public.user_push_subscriptions
  add constraint user_push_subscriptions_provider_check
  check (provider in ('webpush', 'vapid', 'browser', 'native', 'onesignal'));
