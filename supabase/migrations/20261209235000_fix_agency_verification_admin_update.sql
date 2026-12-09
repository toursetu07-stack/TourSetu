-- Restore the narrow Admin UPDATE privilege required by the existing agency
-- verification workflow. The existing Admin-only RLS predicate remains the
-- row-level authorization boundary; non-admin authenticated users still cannot
-- update any agency verification request.
alter table public.agency_verification_requests enable row level security;

drop policy if exists toursetu_admin_update on public.agency_verification_requests;
create policy toursetu_admin_update
  on public.agency_verification_requests
  for update
  to authenticated
  using (public.is_toursetu_admin())
  with check (public.is_toursetu_admin());

grant update (status, denial_reason, reviewed_by, reviewed_at, updated_at)
  on table public.agency_verification_requests
  to authenticated;
