-- Allow PostgREST ON CONFLICT (user_id,event_key) to infer the idempotency index.
-- NULL event keys remain non-conflicting under ordinary PostgreSQL UNIQUE semantics.
drop index if exists public.user_notifications_event_user_unique;
create unique index user_notifications_event_user_unique
  on public.user_notifications(user_id, event_key);
