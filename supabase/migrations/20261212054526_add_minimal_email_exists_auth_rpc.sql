-- Minimal email-existence lookup for sign-in guidance.
-- The privileged lookup stays in the non-exposed private schema; the public
-- RPC is SECURITY INVOKER and returns only one boolean.
create schema if not exists private;

create or replace function private.email_exists(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as u
    where lower(u.email) = lower(btrim(coalesce(p_email, '')))
  );
$$;

revoke all on function private.email_exists(text) from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.email_exists(text) to anon, authenticated;

create or replace function public.email_exists(p_email text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.email_exists(p_email);
$$;

revoke all on function public.email_exists(text) from public;
grant execute on function public.email_exists(text) to anon, authenticated;
