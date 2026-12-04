-- Permit only native browser Web Push provider identifiers.
alter table public.user_push_subscriptions
  drop constraint if exists user_push_subscriptions_provider_check;

alter table public.user_push_subscriptions
  add constraint user_push_subscriptions_provider_check
  check (provider = 'webpush');
