# Agency manual-UPI package checkout setup

This feature is intentionally separate from Hotel, Taxi and the existing `public.bookings` payment flows.

## Production configuration required
1. Set `upiId` in `agency-manual-upi-config.js` to the verified TourSetu UPI VPA.
2. Add the verified QR image at repository root as `upi-qr.png`. The app deliberately disables the UPI intent if the UPI ID is blank.
3. The app uses the existing `/supabase-config` endpoint and Supabase publishable key. Never expose a service-role key.

## Price calculation
For vendor base price ₹25,000: token = round(25,000 × 15%, 2) = ₹3,750; customer total = ₹28,750. Database RPC reads the package base price and stores immutable snapshots; it ignores client-supplied totals.

## Admin
`/admin` requires an authenticated user in `public.toursetu_admin_users`. Migration provisions the existing Auth user `manish66884@gmail.com`. The existing `public.is_toursetu_admin()` function is the authorization source.

## Checkout
Customer must sign in first. Open `/checkout?package=<packages.id>`. Only active approved-agency packages with `agency_base_price` configured can be checked out. UTR must be exactly 12 digits and unique.

## WhatsApp
Admin actions are shown only for confirmed bookings. Links open WhatsApp with a prefilled customer/vendor message; the user must press Send in WhatsApp. This does not silently send messages.

## Deploy and test
1. Review and merge this PR only after GitHub checks and preview tests pass.
2. Apply the migration to the linked Supabase project through the reviewed migration pipeline.
3. Verify the initial admin allowlist row and the RLS policies.
4. Configure the verified UPI ID and QR asset before accepting real payments.
5. Test a ₹25,000 package, expect ₹3,750 token and ₹28,750 total. Test duplicate UTR, malformed UTR, customer access to another customer's booking, non-admin verification, admin confirmation/rejection, and WhatsApp link destinations.
6. Verify Hotel and Taxi bookings continue to use their existing workflows.

## Vendor meetup balance settlement

The 15% platform token remains a separate payment to TourSetu and is verified through the existing UTR workflow. The remaining vendor balance is paid directly to the assigned Agency operator at pickup / meetup.

- Agency operators can view their own manual-UPI booking settlement rows.
- The "85% Meetup Payment Received" action is enabled only after the platform token status is `confirmed`.
- An optional payment-method note (for example, `Cash` or `Direct UPI`) is stored with the confirmation.
- The agency can open a prefilled WhatsApp confirmation to TourSetu containing the booking reference and vendor balance.
- `public.mark_vendor_balance_received` delegates to a private SECURITY DEFINER function that checks the authenticated user, booking agency ownership, confirmed platform-token status, and pending meetup state. A received settlement cannot be confirmed again.
- The Admin dashboard shows the vendor meetup settlement status and method alongside the existing UTR verification state.

For legacy manifest bookings, `vendor_balance_amount` is the saved 85% portion of the full booking total. For direct package checkout rows that use the existing vendor-base-plus-token pricing model, the displayed vendor balance remains the saved vendor base price; it is not relabeled as an 85% mathematical split.
