-- Retire every non-native push provider value. Existing production rows are webpush-only.
alter table public.user_push_subscriptions
  alter column provider set default 'webpush';

update public.user_push_subscriptions
set provider = 'webpush'
where provider is distinct from 'webpush';

alter table public.user_push_subscriptions
  drop constraint if exists user_push_subscriptions_provider_check;

alter table public.user_push_subscriptions
  add constraint user_push_subscriptions_provider_check
  check (provider = 'webpush');
