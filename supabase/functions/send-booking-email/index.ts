import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const APP_URL = "https://toursetu.in";
const FROM = "TourSetu <noreply@toursetu.in>";
const REPLY_TO = "toursetu07@gmail.com";
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://toursetu.in",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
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
const isRejected = (s: string) => ["rejected", "denied", "declined"].includes(s);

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
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) keys.add(legacy);
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    for (const item of Object.values(parsed)) {
      if (typeof item === "string") keys.add(item);
      else if (item && typeof item === "object" && "value" in item && typeof (item as {value: unknown}).value === "string") {
        keys.add((item as {value: string}).value);
      }
    }
  } catch { /* SUPABASE_SECRET_KEYS is optional on legacy projects. */ }
  const custom = Deno.env.get("BOOKING_EMAIL_WEBHOOK_SECRET");
  if (custom) keys.add(custom);
  return [...keys].filter(Boolean);
}

function authorized(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const apiKey = req.headers.get("apikey") || "";
  const candidates = acceptedWebhookKeys();
  return candidates.some((key) => key === bearer || key === apiKey);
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

  async function recipientFor(table: string, row: Record<string, unknown>): Promise<{email: string; name: string}> {
    if (table === "agency_package_bookings") {
      const email = await profileEmail(row.agency_id);
      const { data: agency } = row.agency_id
        ? await admin.from("agency_profiles").select("business_name").eq("id", String(row.agency_id)).maybeSingle()
        : { data: null };
      return { email, name: String(agency?.business_name || "Travel Agency") };
    }
    if (table === "bookings") {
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
      const { data: driver, error } = await admin.from("driver_profiles")
        .select("email,full_name").eq("user_id", String(row.driver_id || "")).maybeSingle();
      if (error) console.warn("Driver email lookup failed", error.message);
      return { email: String(driver?.email || await profileEmail(row.driver_id)), name: String(driver?.full_name || "Taxi Partner") };
    }
    return { email: "", name: "Partner" };
  }

  async function customerEmail(table: string, row: Record<string, unknown>): Promise<string> {
    const direct = String(row.customer_email || "");
    if (direct) return direct;
    return await profileEmail(row.customer_id);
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
        ["Booking ID", row.id], ["Customer", row.customer_name || row.customer_id],
        ["Route", [trip.starting_location, trip.tour_destination].filter(Boolean).join(" → ") || "Taxi trip"],
        ["Travel Date", trip.travel_date || trip.date], ["Guests", trip.passengers || trip.guest_count],
        ["Driver Base Fare", money(row.driver_base_amount)],
        ["TourSetu Commission", money(row.platform_commission_amount)],
        ["Customer Total", money(row.customer_total_amount)],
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
    const recipient = await recipientFor(table, row);
    if (!recipient.email) {
      console.warn("Booking request email skipped: vendor email missing", { table, id: row.id });
      return { skipped: "vendor_email_missing" };
    }
    const bookingId = String(row.id ?? "");
    const base = new URL("/dashboard", APP_URL);
    base.searchParams.set("booking", bookingId);
    const accept = new URL(base); accept.searchParams.set("decision", "accept");
    const deny = new URL(base); deny.searchParams.set("decision", "deny");
    const trip = (row.trip_details && typeof row.trip_details === "object" ? row.trip_details : {}) as Record<string, unknown>;
    const resolvedName = String(row.customer_name || trip.customer_name || await customerName(row.customer_id) || "");
    const emailRow = { ...row, customer_name: resolvedName || row.customer_email || "Customer" };
    const rows = bookingRows(table, emailRow);
    const html = layout("New booking request", `A customer has requested a booking with ${esc(recipient.name)}.`,
      detailsTable(rows) +
      `<div style="margin:24px 0 8px;font-size:14px;line-height:1.6">Sign in to your TourSetu partner dashboard to review this request. The decision links only open the dashboard; the booking cannot be changed from this email.</div>
      <div>${actionButton("Accept Booking", accept.toString(), "#176b52")}${actionButton("Deny Booking", deny.toString(), "#a33b3b")}</div>
      <p style="font-size:12px;color:#71817c;margin-top:18px">You must authenticate in TourSetu before any booking status change is permitted.</p>`);
    const result = await sendEmail(recipient.email, `New TourSetu booking request #${bookingId}`, html, `booking-request-${table}-${bookingId}`);
    return { email_id: result?.id || null, recipient: recipient.email };
  }

  async function statusEmail(table: string, row: Record<string, unknown>, oldRow: Record<string, unknown>) {
    const statusField = table === "hotel_bookings" ? "booking_status" : "status";
    const previous = normalizeStatus(oldRow[statusField]);
    const current = normalizeStatus(row[statusField]);
    if (previous !== "pending" || (!isAccepted(current) && !isRejected(current))) return { skipped: "not_pending_to_final_transition" };
    const to = await customerEmail(table, row);
    if (!to) {
      console.warn("Booking status email skipped: customer email missing", { table, id: row.id });
      return { skipped: "customer_email_missing" };
    }
    const accepted = isAccepted(current);
    const item = text(row.package_title || row.hotel_name || row.room_type || "your trip");
    const html = layout(
      accepted ? "Your booking is confirmed" : "Booking request update",
      accepted ? "Good news — your service provider accepted your request." : "Your service provider was unable to accept this request.",
      detailsTable([["Booking ID", row.id], ["Booking", item], ["Travel Date", row.travel_date || row.check_in_date || "See your dashboard"], ["Status", accepted ? "Accepted / Confirmed" : "Rejected / Denied"]]) +
      `<div style="margin-top:24px">${actionButton("View My Booking", new URL("/dashboard?booking=" + encodeURIComponent(String(row.id)), APP_URL).toString(), "#176b52")}</div>`
    );
    const result = await sendEmail(to, accepted ? `TourSetu booking confirmed #${row.id}` : `TourSetu booking update #${row.id}`, html, `booking-status-${table}-${row.id}-${current}`);
    return { email_id: result?.id || null, recipient: to, status: current };
  }

  return { bookingRequestEmail, statusEmail };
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
    else result = await handlers.statusEmail(table, row, oldRow);
    return Response.json({ success: true, table, type, result }, { headers: corsHeaders });
  } catch (error) {
    console.error("send-booking-email failed", error);
    return Response.json({ error: error instanceof Error ? error.message : "Internal error" }, { status: 500, headers: corsHeaders });
  }
});
