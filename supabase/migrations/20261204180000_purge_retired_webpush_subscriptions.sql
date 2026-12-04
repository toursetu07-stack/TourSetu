-- Existing Web Push endpoints were subscribed with the retired VAPID application-server key.
-- Purge those server-side rows; opted-in browsers will recreate subscriptions using the
-- current public key during their next authenticated page load or explicit Enable action.
delete from public.user_push_subscriptions where provider = 'webpush';
