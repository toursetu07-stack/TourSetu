import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const allowedOrigins = new Set(["https://toursetu.in", "https://www.toursetu.in"]);
function response(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://toursetu.in",
      "Content-Type": "application/json",
    },
  });
}
function fail(label: string, error: unknown): never {
  const message = error instanceof Error ? error.message : String(error || "unknown error");
  throw new Error(label + ": " + message);
}
function assertNoError(label: string, result: { error: { message: string } | null }) {
  if (result.error) fail(label, result.error);
}
function pathsFrom(bucket: string, value: unknown, out: Set<string>) {
  const values: unknown[] = [];
  const flatten = (item: unknown) => {
    if (Array.isArray(item)) item.forEach(flatten);
    else values.push(item);
  };
  flatten(value);
  for (const item of values) {
    if (typeof item !== "string" || !item.trim()) continue;
    const raw = item.trim();
    const marker = "/storage/v1/object/";
    const at = raw.indexOf(marker);
    if (at >= 0) {
      const tail = raw.slice(at + marker.length).split("/");
      if (tail.length >= 2 && ["public", "sign", "authenticated"].includes(tail[0]) && tail[1] === bucket) {
        const path = decodeURIComponent(tail.slice(2).join("/").split("?")[0]);
        if (path) out.add(path);
      }
    } else if (!/^https?:\/\//i.test(raw)) {
      const prefix = bucket + "/";
      out.add(raw.startsWith(prefix) ? raw.slice(prefix.length) : raw.replace(/^\/+/, ""));
    }
  }
}
async function collectFolder(admin: ReturnType<typeof createClient>, bucket: string, folder: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(path: string): Promise<void> {
    let offset = 0;
    while (true) {
      const { data, error } = await admin.storage.from(bucket).list(path, {
        limit: 1000, offset, sortBy: { column: "name", order: "asc" },
      });
      if (error) fail("Could not list Storage bucket " + bucket, error);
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
async function removeFiles(admin: ReturnType<typeof createClient>, bucket: string, files: Set<string>) {
  const paths = [...files].filter(Boolean);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (error) fail("Could not delete uploaded files from " + bucket, error);
  }
}
async function deleteBy(admin: ReturnType<typeof createClient>, table: string, column: string, value: string) {
  const result = await admin.from(table).delete().eq(column, value);
  assertNoError("Could not delete " + table + "." + column, result);
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { ...corsHeaders, "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://toursetu.in" } });
  }
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405, origin);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return response({ error: "Admin authentication required" }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!url || !serviceKey || !anonKey) return response({ error: "Server-side Supabase credentials are not configured" }, 500, origin);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const { data: userData, error: userError } = await caller.auth.getUser(token);
    if (userError || !userData.user) return response({ error: "Admin session is invalid or expired" }, 401, origin);
    const { data: adminRow, error: adminError } = await admin.from("toursetu_admin_users")
      .select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (adminError || !adminRow) return response({ error: "Admin access required" }, 403, origin);

    const body = await req.json().catch(() => ({}));
    const partnerType = String(body.partnerType || "").toLowerCase();
    const partnerUserId = String(body.partnerUserId || "");
    if (!["agency", "hotel", "driver"].includes(partnerType)) return response({ error: "Partner type must be agency, hotel, or driver" }, 400, origin);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(partnerUserId)) return response({ error: "A valid partner user ID is required" }, 400, origin);
    if (partnerUserId === userData.user.id) return response({ error: "You cannot delete your own admin account" }, 400, origin);
    const { data: targetAdmin, error: targetAdminError } = await admin.from("toursetu_admin_users")
      .select("user_id").eq("user_id", partnerUserId).maybeSingle();
    if (targetAdminError) fail("Could not verify target account permissions", targetAdminError);
    if (targetAdmin) return response({ error: "An administrator account cannot be deleted through partner registration review" }, 403, origin);

    const { data: targetAuth, error: targetAuthError } = await admin.auth.admin.getUserById(partnerUserId);
    const authAlreadyDeleted = !targetAuth?.user && (targetAuthError as { status?: number } | null)?.status === 404;
    if (targetAuthError && !authAlreadyDeleted) fail("Could not verify partner Auth account", targetAuthError);

    const requestTable = partnerType === "agency" ? "agency_verification_requests"
      : partnerType === "hotel" ? "hotel_verification_requests" : "driver_profiles";
    const requestColumn = partnerType === "driver" ? "user_id" : "user_id";
    const { data: requestRows, error: requestError } = await admin.from(requestTable).select("*")
      .eq(requestColumn, partnerUserId).limit(5);
    if (requestError) fail("Could not load the partner registration record", requestError);
    if (!targetAuth?.user && !requestRows?.length) return response({ error: "Partner Auth account and registration record were not found; no deletion was performed" }, 404, origin);
    if (requestRows?.some((row: Record<string, unknown>) => String(row.status || "").toLowerCase() === "approved")) {
      return response({ error: "This partner is already approved. Permanent deletion is restricted to pending or submitted registrations." }, 409, origin);
    }
    const profileResult = await admin.from("profiles").select("*").eq("id", partnerUserId).maybeSingle();
    if (profileResult.error) fail("Could not load partner profile", profileResult.error);
    const profile = profileResult.data || {};
    const filesByBucket = new Map<string, Set<string>>();
    const addPaths = (bucket: string, values: unknown[]) => {
      if (!filesByBucket.has(bucket)) filesByBucket.set(bucket, new Set<string>());
      const set = filesByBucket.get(bucket)!;
      values.forEach(value => pathsFrom(bucket, value, set));
    };
    const bucketFolders: Array<[string, string]> = [];
    const linkedBookingError = "This pending partner account is linked to existing booking or payment history. The account has been retained to protect customer and financial records; resolve or reassign those records before permanent deletion.";

    if (partnerType === "agency") {
      const { data: agencyBookings, error: agencyBookingError } = await admin.from("agency_package_bookings").select("id")
        .eq("agency_id", partnerUserId).limit(1);
      if (agencyBookingError) fail("Could not check agency booking history", agencyBookingError);
      const { data: legacyBookings, error: legacyBookingError } = await admin.from("bookings").select("id")
        .eq("agency_id", partnerUserId).limit(1);
      if (legacyBookingError) fail("Could not check legacy agency booking history", legacyBookingError);
      if (agencyBookings?.length || legacyBookings?.length) return response({ error: linkedBookingError }, 409, origin);
      const { data: packageRows, error: packageError } = await admin.from("packages").select("id").eq("agency_id", partnerUserId);
      if (packageError) fail("Could not load agency packages", packageError);
      const packageIds = (packageRows || []).map((x: { id: number }) => x.id);
      if (packageIds.length) {
        const { data: linked, error } = await admin.from("bookings").select("id").in("package_id", packageIds).limit(1);
        if (error) fail("Could not check package booking history", error);
        if (linked?.length) return response({ error: linkedBookingError }, 409, origin);
      }
      const agencyProfile = await admin.from("agency_profiles").select("*").eq("id", partnerUserId).maybeSingle();
      if (agencyProfile.error) fail("Could not load agency profile", agencyProfile.error);
      const row = requestRows?.[0] || {};
      addPaths("agency-verification-documents", [row.gst_document_path, row.business_reg_document_path, row.utdb_registration_certificate_path, row.pan_card_path, row.aadhaar_card_path, row.cancelled_cheque_or_bank_passbook_path, row.commercial_rc_path, row.aitp_commercial_permit_path, row.vehicle_insurance_path, row.fitness_certificate_path, row.commercial_driving_license_path, row.police_verification_id_proof_path]);
      addPaths("business-docs", [profile.business_reg_url, profile.business_license_url, profile.gst_url]);
      bucketFolders.push(["agency-verification-documents", partnerUserId], ["business-docs", partnerUserId]);
    } else if (partnerType === "hotel") {
      const { data: hotels, error: hotelError } = await admin.from("hotels").select("*").eq("owner_id", partnerUserId);
      if (hotelError) fail("Could not load hotel profile", hotelError);
      const hotelIds = (hotels || []).map((x: { hotel_id: string }) => x.hotel_id);
      const { data: roomRows, error: roomError } = hotelIds.length
        ? await admin.from("room_categories").select("id").in("hotel_id", hotelIds)
        : { data: [], error: null };
      if (roomError) fail("Could not load hotel room categories", roomError);
      const roomIds = (roomRows || []).map((x: { id: string }) => x.id);
      const { data: legacyBookings, error: legacyError } = hotelIds.length
        ? await admin.from("bookings").select("id").in("hotel_id", hotelIds).limit(1)
        : { data: [], error: null };
      if (legacyError) fail("Could not check hotel booking history", legacyError);
      const { data: packageBookings, error: packageBookingError } = roomIds.length
        ? await admin.from("bookings").select("id").in("room_category_id", roomIds).limit(1)
        : { data: [], error: null };
      if (packageBookingError) fail("Could not check legacy room booking history", packageBookingError);
      const { data: hotelBookings, error: hotelBookingError } = roomIds.length
        ? await admin.from("hotel_bookings").select("id").in("room_category_id", roomIds).limit(1)
        : { data: [], error: null };
      if (hotelBookingError) fail("Could not check hotel booking history", hotelBookingError);
      if (legacyBookings?.length || packageBookings?.length || hotelBookings?.length) return response({ error: linkedBookingError }, 409, origin);
      const { data: roomPhotoRows, error: roomPhotoError } = hotelIds.length
        ? await admin.from("rooms").select("room_photos_urls").in("hotel_id", hotelIds)
        : { data: [], error: null };
      if (roomPhotoError) fail("Could not load hotel room photo paths", roomPhotoError);
      const row = requestRows?.[0] || {};
      addPaths("hotel-verification-documents", [row.uttarakhand_tourism_utbm_registration_path, row.trade_license_local_authority_license_path, row.gst_certificate_msme_udyam_path, row.fire_safety_noc_path, row.police_noc_path]);
      for (const hotel of hotels || []) {
        addPaths("hotel-images", [hotel.hotel_photos, hotel.parking_photos, hotel.front_pictures_urls, hotel.room_image]);
        addPaths("hotel-media", [hotel.hotel_photos, hotel.parking_photos, hotel.front_pictures_urls, hotel.room_image]);
      }
      for (const room of roomPhotoRows || []) {
        addPaths("hotel-images", [room.room_photos_urls]);
        addPaths("hotel-media", [room.room_photos_urls]);
      }
      bucketFolders.push(["hotel-verification-documents", partnerUserId], ["hotel-images", partnerUserId], ["hotel-media", partnerUserId]);
    } else {
      const { data: requests, error: requestsError } = await admin.from("driver_service_requests").select("id")
        .eq("driver_id", partnerUserId).limit(1);
      if (requestsError) fail("Could not check driver service request history", requestsError);
      if (requests?.length) return response({ error: linkedBookingError }, 409, origin);
      const row = requestRows?.[0] || {};
      addPaths("driver-verification-documents", [row.id_document_path, row.pan_document_path, row.licence_front_path, row.licence_back_path, row.police_verification_path, row.bank_proof_path, row.car_rc_url, row.car_insurance_url]);
      addPaths("driver-vehicle-photos", [row.car_front_photo_url, row.car_back_photo_url, row.car_number_plate_photo_url]);
      const { data: vehicles, error: vehicleError } = await admin.from("driver_vehicles").select("*").eq("driver_id", partnerUserId);
      if (vehicleError) fail("Could not load driver vehicle records", vehicleError);
      for (const vehicle of vehicles || []) {
        addPaths("driver-verification-documents", [vehicle.rc_document_path, vehicle.permit_document_path, vehicle.insurance_document_path, vehicle.fitness_document_path, vehicle.puc_document_path]);
        addPaths("driver-vehicle-photos", [vehicle.vehicle_photo_path]);
      }
      bucketFolders.push(["driver-verification-documents", partnerUserId], ["driver-vehicle-photos", partnerUserId]);
    }

    // Remove exact KYC/photo paths and all objects under the account's UID folder.
    for (const [bucket, folder] of bucketFolders) {
      const folderFiles = await collectFolder(admin, bucket, folder);
      addPaths(bucket, folderFiles);
    }
    for (const [bucket, paths] of filesByBucket) await removeFiles(admin, bucket, paths);

    // Delete partner-owned rows first, while keeping the registration/profile row as a retry anchor.
    if (partnerType === "agency") {
      assertNoError("Could not delete agency packages", await admin.from("packages").delete().eq("agency_id", partnerUserId));
      assertNoError("Could not delete agency business profile", await admin.from("agency_profiles").delete().eq("id", partnerUserId));
      await deleteBy(admin, "agency_privacy_acceptances", "user_id", partnerUserId);
      await deleteBy(admin, "agency_terms_acceptances", "user_id", partnerUserId);
    } else if (partnerType === "hotel") {
      const { data: hotels, error } = await admin.from("hotels").select("hotel_id").eq("owner_id", partnerUserId);
      if (error) fail("Could not reload hotel IDs for deletion", error);
      for (const hotel of hotels || []) assertNoError("Could not delete hotel and its rooms", await admin.from("hotels").delete().eq("hotel_id", hotel.hotel_id));
      await deleteBy(admin, "hotel_privacy_acceptances", "user_id", partnerUserId);
      await deleteBy(admin, "hotel_terms_acceptances", "user_id", partnerUserId);
    } else {
      await deleteBy(admin, "driver_legal_acceptances", "driver_id", partnerUserId);
    }

    // Remove account-scoped notification and referral metadata; booking and payout ledgers are protected above.
    await deleteBy(admin, "user_notifications", "user_id", partnerUserId);
    await deleteBy(admin, "user_push_subscriptions", "user_id", partnerUserId);
    await deleteBy(admin, "user_push_preferences", "user_id", partnerUserId);
    await deleteBy(admin, "referral_codes", "user_id", partnerUserId);
    assertNoError("Could not delete referral attribution rows",
      await admin.from("referrals").delete().or("referrer_user_id.eq." + partnerUserId + ",referred_user_id.eq." + partnerUserId));
    await deleteBy(admin, "referral_login_events", "referrer_user_id", partnerUserId);
    await deleteBy(admin, "referral_login_events", "referred_user_id", partnerUserId);
    await deleteBy(admin, "referral_visits", "referrer_user_id", partnerUserId);

    if (!authAlreadyDeleted) {
      const { error: authDeleteError } = await admin.auth.admin.deleteUser(partnerUserId);
      if (authDeleteError && (authDeleteError as { status?: number }).status !== 404) {
        fail("Partner listings and uploaded files were removed, but Supabase Auth deletion failed; retry this Deny action", authDeleteError);
      }
    }

    // The Auth account is gone. Finish deleting review/profile rows left outside FK cascades.
    if (partnerType === "agency") await deleteBy(admin, "agency_verification_requests", "user_id", partnerUserId);
    else if (partnerType === "hotel") await deleteBy(admin, "hotel_verification_requests", "user_id", partnerUserId);
    else await deleteBy(admin, "driver_profiles", "user_id", partnerUserId);
    await deleteBy(admin, "profiles", "id", partnerUserId);

    return response({ success: true, partnerType, deletedUserId: partnerUserId, message: "Partner registration, account profile, associated listings, KYC files and Supabase Auth user were permanently deleted." }, 200, origin);
  } catch (error) {
    console.error("admin-delete-partner failed", error);
    return response({ error: error instanceof Error ? error.message : "Partner deletion failed" }, 500, origin);
  }
});
