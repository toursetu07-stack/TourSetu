import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const allowedOrigins = new Set(["https://toursetu.in", "https://www.toursetu.in"]);
function response(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://toursetu.in", "Content-Type": "application/json" } });
}

async function collectFiles(admin: ReturnType<typeof createClient>, bucket: string, folder: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(path: string): Promise<void> {
    let offset = 0;
    while (true) {
      const { data, error } = await admin.storage.from(bucket).list(path, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error("Could not list " + bucket + " objects: " + error.message);
      const items = data || [];
      for (const item of items) {
        const child = path ? path + "/" + item.name : item.name;
        if (item.id === null || item.id === undefined) await walk(child);
        else found.push(child);
      }
      if (items.length < 1000) break;
      offset += items.length;
    }
  }
  await walk(folder);
  return found;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...corsHeaders, "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://toursetu.in" } });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405, origin);
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return response({ error: "Admin authentication required" }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!url || !serviceKey || !anonKey) return response({ error: "Server-side Supabase credentials are not configured" }, 500, origin);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { data: userData, error: userError } = await caller.auth.getUser(token);
    if (userError || !userData.user) return response({ error: "Admin session is invalid or expired" }, 401, origin);
    const { data: adminRow, error: adminError } = await admin.from("toursetu_admin_users").select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (adminError || !adminRow) return response({ error: "Admin access required" }, 403, origin);

    const body = await req.json().catch(() => ({}));
    const driverUserId = String(body.driverUserId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(driverUserId)) return response({ error: "A valid driver account ID is required" }, 400, origin);
    if (driverUserId === userData.user.id) return response({ error: "You cannot delete your own admin account" }, 400, origin);
    const { data: targetAdmin, error: targetAdminError } = await admin.from("toursetu_admin_users").select("user_id").eq("user_id", driverUserId).maybeSingle();
    if (targetAdminError) throw targetAdminError;
    if (targetAdmin) return response({ error: "An administrator account cannot be deleted through driver review" }, 403, origin);

    const [customerBookings, agencyBookings, auditRows] = await Promise.all([
      admin.from("agency_package_bookings").select("customer_id").eq("customer_id", driverUserId).limit(1),
      admin.from("agency_package_bookings").select("agency_id").eq("agency_id", driverUserId).limit(1),
      admin.from("toursetu_admin_audit_log").select("actor_user_id").eq("actor_user_id", driverUserId).limit(1),
    ]);
    if (customerBookings.error || agencyBookings.error || auditRows.error) throw customerBookings.error || agencyBookings.error || auditRows.error;
    if (customerBookings.data?.length || agencyBookings.data?.length) return response({ error: "This account is linked to an agency booking as a customer or agency. The booking history is protected, so the account cannot be auto-deleted until that booking is reassigned or handled." }, 409, origin);
    if (auditRows.data?.length) return response({ error: "This account has immutable administrator audit history and cannot be deleted through driver review." }, 409, origin);

    const { data: driver, error: driverError } = await admin.from("driver_profiles").select("user_id,email,status").eq("user_id", driverUserId).maybeSingle();
    if (driverError) throw driverError;
    if (!driver) return response({ error: "Driver application was not found; no account was deleted" }, 404, origin);

    // Clear nullable foreign-key references first so Auth deletion cannot be blocked by stale reviewer/referrer IDs.
    const nullableReferences = await Promise.all([
      admin.from("bookings").update({ referrer_user_id: null }).eq("referrer_user_id", driverUserId),
      admin.from("driver_profiles").update({ reviewed_by: null }).eq("reviewed_by", driverUserId),
      admin.from("hotel_bookings").update({ utr_verified_by: null }).eq("utr_verified_by", driverUserId),
      admin.from("agency_package_bookings").update({ vendor_balance_received_by: null }).eq("vendor_balance_received_by", driverUserId),
    ]);
    const referenceError = nullableReferences.find(result => result.error)?.error;
    if (referenceError) throw new Error("Could not detach historical account references: " + referenceError.message);

    // Remove every object under the driver's UID in both driver buckets before deleting Auth.
    for (const bucket of ["driver-verification-documents", "driver-vehicle-photos"]) {
      const files = await collectFiles(admin, bucket, driverUserId);
      for (let i = 0; i < files.length; i += 100) {
        const { error } = await admin.storage.from(bucket).remove(files.slice(i, i + 100));
        if (error) throw new Error("Could not remove driver files from " + bucket + ": " + error.message);
      }
    }
    const { error: deleteError } = await admin.auth.admin.deleteUser(driverUserId);
    if (deleteError) throw new Error("Driver documents were removed, but Auth account deletion failed: " + deleteError.message);
    return response({ success: true, deletedUserId: driverUserId, email: driver.email }, 200, origin);
  } catch (error) {
    console.error("admin-delete-driver failed", error);
    return response({ error: error instanceof Error ? error.message : "Driver deletion failed" }, 500, origin);
  }
});
