# send-booking-email

Supabase Database Webhook receiver for transactional booking email.

## Production setup

- Function: `send-booking-email`
- From: `TourSetu <noreply@toursetu.in>`
- Uses the existing `RESEND_API_KEY` Supabase secret.
- Deploy with JWT verification disabled because Database Webhooks use the project's secret API key. The handler validates the `apikey` or Bearer credential against Supabase's configured server secret keys / service-role key. Never expose these keys in browser code.
- All email links are direct TourSetu URLs. Resend click/open tracking is a domain-level setting (not a per-email `/emails` request option); keep both toggles OFF for `toursetu.in` in Resend → Domains → toursetu.in → Configuration to prevent tracking redirects/pixels.

## Database Webhooks to create

Create POST webhooks to `https://udfwcqrmksfyeigxgdws.supabase.co/functions/v1/send-booking-email` with the Supabase secret key added as the authorization credential.

| Table | Events | Purpose |
| --- | --- | --- |
| `public.agency_package_bookings` | INSERT, UPDATE | New package requests; supports status transitions if a status field is introduced |
| `public.hotel_bookings` | INSERT, UPDATE | Hotel request and `booking_status` decision updates |
| `public.driver_service_requests` | INSERT, UPDATE | Taxi request and `status` decision updates |
| `public.bookings` | INSERT, UPDATE | Legacy agency booking requests and `status` decision updates |

The current `agency_package_bookings` schema does not contain a booking-status column. Existing agency status decisions are stored on the legacy `bookings.status` column; this function listens there for those status emails. Do not remove the legacy webhook until that workflow is migrated.

Each webhook sends the standard Supabase Database Webhook JSON payload (type, table, schema, record, old_record). Configure both INSERT and UPDATE on each listed table. The function ignores unrelated updates.

## Security behavior

Accept/Deny buttons are navigation links only: both open exactly `https://toursetu.in/dashboard?booking=<id>` so the signed-in partner can review the request and choose an action in the dashboard. The function does not update booking records. Existing authenticated dashboard authorization must gate any status mutation; unauthenticated users must sign in first. Keep the dashboard's existing vendor ownership and RLS checks in place.
