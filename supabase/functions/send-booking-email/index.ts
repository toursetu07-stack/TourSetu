import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const APP_URL = "https://toursetu.in";
const FROM = "TourSetu <noreply@toursetu.in>";
const REPLY_TO = "toursetu07@gmail.com";
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://toursetu.in",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-supabase-webhook-source, x-supabase-webhook-secret, x-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type WebhookPayload = {
  type?: string;
  table?: string;
  schema?: string;
  record?: Record<string, unknown> | null;
  old_record?: Record<string, unknown> | null;
};

const text = (value: unknown, fallback = "—") =>
  value === null || value === undefined || String(value).trim() === "" ? fallback : String(value);
const esc = (value: unknown) => text(value).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c] ?? c));
const money = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2,
  }).format(n) : "—";
};
const normalizeStatus = (value: unknown) => String(value ?? "").trim().toLowerCase();
const isAccepted = (s: string) => ["accepted", "confirmed", "approved"].includes(s);
const isRejected = (s: string) => ["rejected", "denied", "declined", "cancelled", "canceled"].includes(s);

function layout(title: string, intro: string, content: string) {
  return `<!doctype html><html><body style="margin:0;background:#f3f6f5;font-family:Arial,Helvetica,sans-serif;color:#18352f">
  <div style="max-width:640px;margin:28px auto;background:#fff;border:1px solid #e2eae7;border-radius:16px;overflow:hidden">
    <div style="background:#164b3f;padding:24px 28px;color:#fff">
      <div style="font-size:13px;letter-spacing:1.5px;font-weight:bold">TOURSETU</div>
      <h1 style="font-size:23px;line-height:1.3;margin:12px 0 6px">${title}</h1>
      <p style="margin:0;color:#d8e8e2;font-size:14px;line-height:1.6">${intro}</p>
    </div>
    <div style="padding:26px 28px">${content}</div>
    <div style="padding:18px 28px;background:#f8faf9;color:#71817c;font-size:12px;line-height:1.6">
      This is an automated transactional email from TourSetu. Please do not reply with sensitive payment credentials.
      <br><a href="https://toursetu.in" style="color:#17614f">toursetu.in</a>
    </div>
  </div></body></html>`;
}

function detailsTable(rows: Array<[string, unknown]>) {
  return `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">${rows.map(([k,v]) =>
    `<tr><td style="padding:11px 8px;border-bottom:1px solid #edf1ef;color:#64746f;width:42%">${esc(k)}</td><td style="padding:11px 8px;border-bottom:1px solid #edf1ef;color:#18352f;font-weight:600">${esc(v)}</td></tr>`
  ).join("")}</table>`;
}

function actionButton(label: string, href: string, background: string) {
  return `<a href="${esc(href)}" style="display:inline-block;margin:6px 6px 0 0;padding:13px 18px;border-radius:8px;background:${background};color:#fff;text-decoration:none;font-size:14px;font-weight:bold">${label}</a>`;
}

async function sendEmail(to: string, subject: string, html: string, idempotencyKey: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey.slice(0, 256),
    },
    body: JSON.stringify({
      from: FROM,
      reply_to: REPLY_TO,
      to: [to],
      subject,
      html,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Resend email request failed", response.status, result);
    throw new Error(`Resend returned HTTP ${response.status}`);
  }
  return result;
}

function acceptedWebhookKeys(): string[] {
  const keys = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && value.trim()) keys.add(value.trim());
  };

  // Only private credentials belong here. Never trust the publishable/anon key:
  // it is public and cannot authenticate a database webhook.
  add(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  add(Deno.env.get("BOOKING_EMAIL_WEBHOOK_SECRET"));
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    for (const item of Object.values(parsed)) {
      if (typeof item === "string") add(item);
      else if (item && typeof item === "object" && "value" in item) {
        add((item as { value: unknown }).value);
      }
    }
  } catch {
    // SUPABASE_SECRET_KEYS is optional on legacy projects.
  }
  return [...keys];
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function authorized(req: Request): boolean {
  const authorization = req.headers.get("authorization") || "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  const candidates = [
    bearer,
    req.headers.get("apikey") || "",
    req.headers.get("x-supabase-webhook-secret") || "",
    req.headers.get("x-webhook-secret") || "",
  ].filter(Boolean);
  const expected = acceptedWebhookKeys();
  if (!expected.length) {
    console.error("Webhook auth is not configured: no private webhook credential is available");
    return false;
  }

  // x-supabase-webhook-source is useful for diagnostics, but is deliberately
  // not accepted as authentication because clients can forge it.
  return candidates.some((candidate) =>
    expected.some((key) => constantTimeEqual(candidate, key))
  );
}

async function main() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) throw new Error("Supabase server environment is incomplete");
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  async function profileEmail(userId: unknown): Promise<string> {
    if (!userId) return "";
    const { data, error } = await admin.from("profiles").select("email").eq("id", String(userId)).maybeSingle();
    if (error) console.warn("Profile email lookup failed", error.message);
    return String(data?.email || "");
  }

  async function driverRecipient(userId: unknown): Promise<{email: string; name: string}> {
    if (!userId) return { email: "", name: "Taxi Partner" };
    const id = String(userId);
    const { data: driver, error } = await admin.from("driver_profiles")
      .select("user_id,email,full_name,status").eq("user_id", id).maybeSingle();
    if (error) console.warn("Driver profile lookup failed", error.message);
    let email = String(driver?.email || "");
    if (!email) {
      const { data, error: authError } = await admin.auth.admin.getUserById(id);
      if (authError) console.warn("Driver auth email lookup failed", authError.message);
      email = String(data?.user?.email || "");
    }
    return { email, name: String(driver?.full_name || "Taxi Partner") };
  }

  async function driverRecipients(row: Record<string, unknown>): Promise<Array<{email: string; name: string}>> {
    if (row.driver_id) {
      const recipient = await driverRecipient(row.driver_id);
      return recipient.email ? [recipient] : [];
    }
    // driver_profiles has a single lifecycle field: only approved drivers are eligible
    // for open/broadcast requests. Resolve a missing profile email from auth.users.
    const { data: drivers, error } = await admin.from("driver_profiles")
      .select("user_id,email,full_name,status").eq("status", "approved");
    if (error) {
      console.error("Approved driver lookup failed", error.message);
      throw new Error("Could not load approved taxi partners");
    }
    const resolved = await Promise.all((drivers || []).map(async (driver) => {
      const recipient = await driverRecipient(driver.user_id);
      return recipient;
    }));
    const unique = new Map<string, {email: string; name: string}>();
    for (const recipient of resolved) {
      const email = recipient.email.trim().toLowerCase();
      if (email) unique.set(email, { ...recipient, email });
    }
    return [...unique.values()];
  }

  function isTaxiBooking(row: Record<string, unknown>): boolean {
    const kind = String(row.booking_type || "").toLowerCase();
    return kind.includes("taxi") || kind.includes("driver") ||
      row.pickup_km_rate != null || row.pickup_distance_km != null ||
      row.pickup_distance_origin != null || row.pickup_distance_destination != null;
  }

  async function recipientFor(table: string, row: Record<string, unknown>): Promise<{email: string; name: string}> {
    if (table === "agency_package_bookings") {
      const email = await profileEmail(row.agency_id);
      const { data: agency } = row.agency_id
        ? await admin.from("agency_profiles").select("business_name").eq("id", String(row.agency_id)).maybeSingle()
        : { data: null };
      return { email, name: String(agency?.business_name || "Travel Agency") };
    }
    if (table === "bookings") {
      if (isTaxiBooking(row)) return { email: "", name: "Taxi Partner" };
      const email = String(row.agency_email || await profileEmail(row.agency_id));
      return { email, name: "Travel Agency" };
    }
    if (table === "hotel_bookings") {
      const { data: category, error: categoryError } = await admin.from("room_categories")
        .select("hotel_id").eq("id", row.room_category_id).maybeSingle();
      if (categoryError) console.warn("Room category lookup failed", categoryError.message);
      const { data: hotel, error: hotelError } = category?.hotel_id
        ? await admin.from("hotels").select("owner_id,hotel_name").eq("hotel_id", category.hotel_id).maybeSingle()
        : { data: null, error: null };
      if (hotelError) console.warn("Hotel owner lookup failed", hotelError.message);
      return { email: await profileEmail(hotel?.owner_id), name: String(hotel?.hotel_name || row.hotel_name || "Hotel Partner") };
    }
    if (table === "driver_service_requests") {
      return await driverRecipient(row.driver_id);
    }
    return { email: "", name: "Partner" };
  }

  async function customerEmail(_table: string, row: Record<string, unknown>): Promise<string> {
    for (const field of ["customer_email", "email", "guest_email", "passenger_email"]) {
      const value = String(row[field] || "").trim();
      if (value) return value;
    }
    const userId = row.customer_id || row.user_id;
    if (!userId) return "";
    const fromProfile = await profileEmail(userId);
    if (fromProfile) return fromProfile;
    const { data, error } = await admin.auth.admin.getUserById(String(userId));
    if (error) console.warn("Customer auth email lookup failed", error.message);
    return String(data?.user?.email || "");
  }

  async function customerName(userId: unknown): Promise<string> {
    if (!userId) return "";
    const { data, error } = await admin.auth.admin.getUserById(String(userId));
    if (error) console.warn("Customer name lookup failed", error.message);
    const metadata = data?.user?.user_metadata || {};
    return String(metadata.full_name || metadata.name || metadata.display_name ||
      [metadata.first_name, metadata.last_name].filter(Boolean).join(" ") || "");
  }

  function bookingRows(table: string, row: Record<string, unknown>): Array<[string, unknown]> {
    if (table === "agency_package_bookings") {
      const base = Number(row.vendor_base_price ?? row.package_total_amount ?? 0);
      const commission = Number(row.platform_token_amount ?? base * 0.15);
      return [
        ["Booking ID", row.id], ["Customer", row.customer_name], ["Package", row.package_title],
        ["Travel Date", row.travel_date], ["Guests", row.guest_count],
        ["Vendor Base Price", money(base)], ["TourSetu Commission (15%)", money(commission)],
        ["Customer Total", money(row.customer_total_amount ?? base + commission)],
      ];
    }
    if (table === "hotel_bookings") {
      return [
        ["Booking ID", row.id], ["Customer", row.customer_name || row.customer_id],
        ["Hotel", row.hotel_name], ["Room", row.room_type], ["Location", row.location],
        ["Check-in", row.check_in_date], ["Check-out", row.check_out_date],
        ["Guests", row.guests_count], ["Rooms", row.rooms_booked],
        ["Room Subtotal", money(row.subtotal_amount)], ["Fees", money(Number(row.gateway_fee || 0) + Number(row.service_fee || 0))],
        ["Total", money(row.total_amount)],
      ];
    }
    if (table === "driver_service_requests") {
      const trip = (row.trip_details && typeof row.trip_details === "object" ? row.trip_details : {}) as Record<string, unknown>;
      return [
        ["Booking ID", row.id], ["Customer", row.customer_name || trip.customer_name || row.customer_id],
        ["Route", [trip.starting_location, trip.tour_destination].filter(Boolean).join(" → ") || "Taxi trip"],
        ["Travel Date", trip.travel_date || trip.date], ["Pickup Time", trip.pickup_time],
        ["Passengers", trip.passengers || trip.guest_count], ["Vehicle", trip.vehicle_model],
        ["Driver Base Fare", money(row.driver_base_amount)],
        ["TourSetu Commission", money(row.platform_commission_amount)],
        ["Customer Total", money(row.customer_total_amount)],
      ];
    }
    if (table === "bookings" && isTaxiBooking(row)) {
      return [
        ["Booking ID", row.id], ["Customer", row.customer_name || row.customer_id],
        ["Route", [row.pickup_distance_origin, row.pickup_distance_destination].filter(Boolean).join(" → ") || row.selected_vehicles || "Taxi trip"],
        ["Travel Date", row.travel_date], ["Vehicle", row.selected_vehicles],
        ["Distance", row.pickup_distance_km == null ? "—" : String(row.pickup_distance_km) + " km"],
        ["Driver Base Fare", money(row.platform_commission_base_amount ?? row.total_price)],
        ["TourSetu Commission", money(row.platform_commission_amount)],
        ["Customer Total", money(row.customer_paid_amount ?? row.total_amount ?? row.total_price)],
      ];
    }
    return [
      ["Booking ID", row.id], ["Customer", row.customer_name || row.customer_id],
      ["Package / Route", row.package_title || row.selected_vehicles || row.package_id],
      ["Travel Date", row.travel_date], ["Guests", row.guest_count],
      ["Total Price", money(row.customer_total_amount ?? row.total_price ?? row.total_amount)],
    ];
  }

  async function bookingRequestEmail(table: string, row: Record<string, unknown>) {
    const taxiRequest = table === "driver_service_requests" || (table === "bookings" && isTaxiBooking(row));
    const recipients = taxiRequest ? await driverRecipients(row) : [await recipientFor(table, row)];
    const validRecipients = recipients.filter((recipient) => recipient.email);
    if (!validRecipients.length) {
      console.warn("Booking request email skipped: vendor email missing", { table, id: row.id, taxiRequest });
      return { skipped: "vendor_email_missing", recipient_count: 0 };
    }
    const bookingId = String(row.id ?? "");
    const base = new URL("/dashboard", APP_URL);
    base.searchParams.set("booking", bookingId);
    const trip = (row.trip_details && typeof row.trip_details === "object" ? row.trip_details : {}) as Record<string, unknown>;
    const resolvedName = String(row.customer_name || trip.customer_name || await customerName(row.customer_id) || "");
    const emailRow = { ...row, customer_name: resolvedName || row.customer_email || "Customer" };
    const rows = bookingRows(table, emailRow);
    const results = await Promise.all(validRecipients.map(async (recipient) => {
      const html = layout("New booking request", `A customer has requested a booking with ${esc(recipient.name)}.`,
        detailsTable(rows) +
        `<div style="margin:24px 0 8px;font-size:14px;line-height:1.6">Sign in to your TourSetu partner dashboard to review this request. The decision links only open the dashboard; the booking cannot be changed from this email.</div>
        <div>${actionButton("Accept Booking", base.toString(), "#176b52")}${actionButton("Deny Booking", base.toString(), "#a33b3b")}</div>
        <p style="font-size:12px;color:#71817c;margin-top:18px">You must authenticate in TourSetu before any booking status change is permitted.</p>`);
      const result = await sendEmail(recipient.email, `New TourSetu booking request #${bookingId}`, html, `booking-request-${table}-${bookingId}-${recipient.email.toLowerCase()}`);
      return { email_id: result?.id || null, recipient: recipient.email };
    }));
    return { recipient_count: results.length, recipients: results };
  }

  function bookingServiceType(table: string, row: Record<string, unknown>): "Tour Agency" | "Agency Fleet" | "Hotel" | "Taxi" {
    // Taxi is reserved for the dedicated independent-driver request workflow.
    if (table === "driver_service_requests") return "Taxi";
    if (table === "hotel_bookings") return "Hotel";
    if (table === "agency_package_bookings") return "Tour Agency";
    if (table === "bookings") {
      const kind = String(row.booking_type || "").toLowerCase();
      if (row.hotel_id || kind.includes("hotel") || row.room_type) return "Hotel";
      const selected = String(row.selected_vehicles || "");
      if (/vehicle_id\s*:/i.test(selected)) return "Agency Fleet";
      return "Tour Agency";
    }
    return "Tour Agency";
  }

  async function bookingSummary(table: string, row: Record<string, unknown>): Promise<string> {
    const trip = (row.trip_details && typeof row.trip_details === "object" ? row.trip_details : {}) as Record<string, unknown>;
    if (table === "hotel_bookings" || (table === "bookings" && bookingServiceType(table, row) === "Hotel")) {
      return [row.hotel_name || "Hotel stay", row.room_type, row.location].filter(Boolean).map(String).join(" · ");
    }
    if (table === "driver_service_requests") {
      return [row.pickup_distance_origin || trip.starting_location, row.pickup_distance_destination || trip.tour_destination]
        .filter(Boolean).map(String).join(" → ") || String(trip.vehicle_model || "Taxi trip");
    }

    const packageId = Number(row.package_id);
    const selected = String(row.selected_vehicles || "");
    const matches = [...selected.matchAll(/(\d+)\s*x\s*vehicle_id\s*:\s*([A-Za-z0-9_-]+)/gi)];
    if (matches.length && Number.isSafeInteger(packageId) && packageId > 0) {
      const { data: pkg, error } = await admin.from("packages").select("title,vehicles")
        .eq("id", packageId).maybeSingle();
      if (error) console.warn("Agency package vehicle-name lookup failed", error.message);
      const vehicles = Array.isArray(pkg?.vehicles) ? pkg.vehicles as Array<Record<string, unknown>> : [];
      const labels = matches.map((match) => {
        const vehicleId = match[2];
        const vehicle = vehicles.find((item) => String(item.id || "") === vehicleId);
        const name = String(vehicle?.name || vehicle?.model || "Vehicle");
        return `${match[1]}× ${name}`;
      });
      return [String(row.package_title || pkg?.title || "Agency package"), ...labels].filter(Boolean).join(" · ");
    }

    const cleanSelected = selected
      .replace(/(\d+)\s*x\s*vehicle_id\s*:\s*[A-Za-z0-9_-]+/gi, "$1× Vehicle")
      .replace(/vehicle_id\s*:\s*[A-Za-z0-9_-]+/gi, "Vehicle")
      .trim();
    return [String(row.package_title || "Agency package"), cleanSelected].filter(Boolean).join(" · ");
  }

  async function utrDecisionEmail(table: string, row: Record<string, unknown>, oldRow: Record<string, unknown>) {
    // UTR decisions live on each workflow's source booking row. public.bookings
    // is a legacy summary row and has no UTR state of its own.
    const stateField = table === "agency_package_bookings" ? "payment_status" :
      table === "hotel_bookings" ? "manual_upi_status" :
      table === "driver_service_requests" ? "utr_status" : "";
    if (!stateField) return { skipped: "table_has_no_utr_state" };
    const previous = normalizeStatus(oldRow[stateField]);
    const current = normalizeStatus(row[stateField]);
    const pending = ["pending_verification", "utr_submitted", "submitted"];
    const confirmed = ["confirmed", "verified", "approved", "paid"];
    const rejected = ["rejected", "declined"];
    if (!pending.includes(previous) || (!confirmed.includes(current) && !rejected.includes(current))) {
      return { skipped: "not_a_pending_to_terminal_utr_transition", previous, current };
    }

    const isConfirmed = confirmed.includes(current);
    const to = await customerEmail(table, row);
    if (!to) {
      console.warn("UTR decision email skipped: customer email missing", { table, id: row.id });
      return { skipped: "customer_email_missing", previous, current };
    }

    const serviceType = bookingServiceType(table, row);
    const summary = await bookingSummary(table, row);
    const trip = (row.trip_details && typeof row.trip_details === "object" ? row.trip_details : {}) as Record<string, unknown>;
    const dates = table === "hotel_bookings"
      ? [row.check_in_date, row.check_out_date].filter(Boolean).join(" – ")
      : String(row.travel_date || trip.travel_date || trip.date || "See your TourSetu dashboard");
    const amount = table === "agency_package_bookings"
      ? row.platform_token_amount
      : row.platform_commission_amount;
    const utrNumber = row.utr_number;
    const note = table === "agency_package_bookings"
      ? row.verification_note
      : row.utr_verification_note;
    const badge = isConfirmed
      ? '<span style="display:inline-block;padding:8px 12px;border-radius:999px;background:#e5f4ed;color:#176b52;font-size:12px;font-weight:bold;letter-spacing:.2px">Payment Verified · Booking Confirmed</span>'
      : '<span style="display:inline-block;padding:8px 12px;border-radius:999px;background:#fff0e8;color:#a44720;font-size:12px;font-weight:bold;letter-spacing:.2px">UTR Rejected · Action Required</span>';
    const copy = isConfirmed
      ? "Your 12-digit UTR payment has been verified. Your booking is now confirmed and vendor contact details are unlocked in your dashboard."
      : "We could not verify the 12-digit UTR submitted for your booking. Please review the details and submit a valid UTR on your dashboard to confirm your booking.";
    const details = detailsTable([
      ["Booking ID", row.id],
      ["Service Type", serviceType],
      ["Package / Stay / Trip", summary],
      ["Travel / Stay Dates", dates],
      ["UTR Number", utrNumber],
      ["Amount", money(amount)],
    ]);
    const reason = !isConfirmed && String(note || "").trim()
      ? '<div style="margin-top:18px;padding:14px 16px;border-left:4px solid #d97745;background:#fff7f2;border-radius:6px"><strong style="font-size:13px">Admin rejection reason</strong><p style="margin:6px 0 0;font-size:14px;line-height:1.6">' + esc(note) + '</p></div>'
      : "";
    const cta = actionButton(
      isConfirmed ? "View Confirmed Booking" : "Resubmit UTR Now",
      new URL("/signin", APP_URL).toString(),
      isConfirmed ? "#176b52" : "#a44720",
    );
    const html = layout(
      isConfirmed ? "Your payment is verified" : "Your payment needs attention",
      isConfirmed ? "Your TourSetu booking is confirmed." : "Please review your UTR submission to continue your booking.",
      '<div style="margin-bottom:18px">' + badge + '</div>' +
      '<p style="margin:0 0 20px;font-size:15px;line-height:1.75;color:#344d46">' + copy + '</p>' +
      details + reason +
      '<div style="margin-top:24px">' + cta + '</div>',
    );
    const subject = isConfirmed
      ? `Booking Confirmed: Payment verified for TourSetu #${row.id}`
      : `Action Required: Payment UTR rejected for TourSetu #${row.id}`;
    const fingerprintInput = [table, row.id, current, String(utrNumber || ""), String(row.utr_verified_at || row.verified_at || row.updated_at || "")].join("|");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprintInput));
    const fingerprint = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const result = await sendEmail(to, subject, html, `utr-decision-${table}-${row.id}-${current}-${fingerprint}`);
    return {
      email_id: result?.id || null,
      recipient: to,
      service_type: serviceType,
      decision: isConfirmed ? "confirmed" : "rejected",
      previous_status: previous,
      current_status: current,
    };
  }

  async function statusEmail(table: string, row: Record<string, unknown>, oldRow: Record<string, unknown>) {
    // agency_package_bookings has no status field in the live schema; the linked legacy booking
    // emits its status event through public.bookings instead.
    const statusField = table === "hotel_bookings" ? "booking_status" :
      (table === "agency_package_bookings" && row.status === undefined && row.booking_status !== undefined ? "booking_status" : "status");
    if (row[statusField] === undefined || oldRow[statusField] === undefined) {
      return { skipped: "status_column_missing", status_field: statusField };
    }
    const previous = normalizeStatus(oldRow[statusField]);
    const current = normalizeStatus(row[statusField]);
    if (!current || previous === current) return { skipped: "status_unchanged" };
    const accepted = isAccepted(current);
    const denied = isRejected(current);
    if (!accepted && !denied) return { skipped: "status_not_customer_terminal_state", previous, current };

    const to = await customerEmail(table, row);
    if (!to) {
      console.warn("Booking status email skipped: customer email missing", { table, id: row.id });
      return { skipped: "customer_email_missing" };
    }
    const serviceType = bookingServiceType(table, row);
    const displayStatus = accepted ? "Accepted" : "Denied";
    const summary = await bookingSummary(table, row);
    const trip = (row.trip_details && typeof row.trip_details === "object" ? row.trip_details : {}) as Record<string, unknown>;
    const dateSummary = table === "hotel_bookings" ? [row.check_in_date, row.check_out_date].filter(Boolean).join(" – ") :
      String(row.travel_date || trip.travel_date || trip.date || "See your TourSetu dashboard");
    const dashboardUrl = new URL("/dashboard?booking=" + encodeURIComponent(String(row.id)), APP_URL).toString();
    const html = layout(
      accepted ? "Your booking has been accepted" : "Your booking request was denied",
      accepted
        ? serviceType === "Taxi" ? "Good news — your taxi driver accepted your request."
          : serviceType === "Tour Agency" ? "Good news — your tour agency accepted your request."
          : serviceType === "Agency Fleet" ? "Good news — your agency fleet accepted your request."
          : "Good news — your hotel provider accepted your request."
        : serviceType === "Taxi" ? "Your taxi driver denied or cancelled your request."
          : serviceType === "Tour Agency" ? "Your tour agency denied or cancelled your request."
          : serviceType === "Agency Fleet" ? "Your agency fleet denied or cancelled your request."
          : "Your hotel provider denied or cancelled your request.",
      detailsTable([["Booking ID", row.id], ["Service Type", serviceType], ["Package / Stay / Trip", summary],
        ["Travel / Stay Dates", dateSummary], ["Status", displayStatus]]) +
      '<div style="margin-top:24px">' + actionButton("View Booking on TourSetu", dashboardUrl, accepted ? "#176b52" : "#53645f") +
      '<p style="font-size:13px;line-height:1.6;color:#64746f;margin-top:18px">Visit <a href="https://toursetu.in" style="color:#17614f">https://toursetu.in</a> to view your booking details.</p>'
    );
    const explicitVersion = row.updated_at || row.driver_response_at || row.approved_at || row.denied_at || row.cancelled_at;
    const transitionMaterial = JSON.stringify({ previous, current, record: row, old_record: oldRow });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(transitionMaterial));
    const fingerprint = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const eventVersion = String(explicitVersion || fingerprint);
    const idempotencyKey = "booking-status-" + table + "-" + row.id + "-" + eventVersion;
    const result = await sendEmail(to, accepted ? "TourSetu booking accepted #" + row.id : "TourSetu booking denied #" + row.id, html, idempotencyKey);
    return { email_id: result?.id || null, recipient: to, service_type: serviceType, status: displayStatus, previous_status: previous, current_status: current };
  }

  return { bookingRequestEmail, statusEmail, utrDecisionEmail };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "POST required" }, { status: 405, headers: corsHeaders });
  if (!authorized(req)) return Response.json({ error: "Unauthorized webhook" }, { status: 401, headers: corsHeaders });

  try {
    const payload = await req.json() as WebhookPayload;
    const table = String(payload.table || "");
    const type = String(payload.type || "").toUpperCase();
    const row = payload.record || null;
    const oldRow = payload.old_record || {};
    const supported = ["agency_package_bookings", "bookings", "hotel_bookings", "driver_service_requests"];
    if (payload.schema && payload.schema !== "public") return Response.json({ ignored: "unsupported_schema" }, { headers: corsHeaders });
    if (!supported.includes(table) || !row || !["INSERT", "UPDATE"].includes(type)) {
      return Response.json({ ignored: true, table, type }, { headers: corsHeaders });
    }

    const handlers = await main();
    let result: unknown;
    if (type === "INSERT") result = await handlers.bookingRequestEmail(table, row);
    else {
      const utrResult = await handlers.utrDecisionEmail(table, row, oldRow);
      const utrSkip = utrResult && typeof utrResult === "object" && "skipped" in utrResult
        ? String((utrResult as { skipped: unknown }).skipped)
        : "";
      if (["table_has_no_utr_state", "not_a_pending_to_terminal_utr_transition"].includes(utrSkip)) {
        result = await handlers.statusEmail(table, row, oldRow);
      } else {
        result = utrResult;
      }
    }
    return Response.json({ success: true, table, type, result }, { headers: corsHeaders });
  } catch (error) {
    console.error("send-booking-email failed", error);
    return Response.json({ error: error instanceof Error ? error.message : "Internal error" }, { status: 500, headers: corsHeaders });
  }
});
