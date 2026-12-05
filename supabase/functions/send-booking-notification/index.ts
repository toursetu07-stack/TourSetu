import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing authorization" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const configuredVapidSubject = Deno.env.get("VAPID_SUBJECT") || "";
    const requestOrigin = req.headers.get("origin") || "";
    const appUrl = (Deno.env.get("TOURSETU_APP_URL") || requestOrigin || "https://toursetu.in").replace(/\/$/, "");
    // web-push 3.x validates the subject as an HTTP(S) URL; a mailto: value
    // can throw before any booking notification is persisted.
    const vapidSubject = (() => {
      try {
        const configured = new URL(configuredVapidSubject);
        if (configured.protocol === "https:" || configured.protocol === "http:") return configured.toString();
      } catch { /* use the canonical app origin below */ }
      try {
        const fallback = new URL(Deno.env.get("TOURSETU_APP_URL") || "https://toursetu.in");
        if (fallback.protocol === "https:" || fallback.protocol === "http:") return fallback.origin;
      } catch { /* use hard-coded canonical HTTPS origin */ }
      console.warn("VAPID_SUBJECT is not an HTTP(S) URL; using https://toursetu.in.");
      return "https://toursetu.in";
    })();

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error("Missing notification function secrets/config");
      return json({ error: "Notification service is not configured." }, 500);
    }

    // Validate the caller's Supabase session before using the service-role client.
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json({ error: "Unauthorized" }, 401);

    const callerId = userData.user.id;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let webPushConfigured = Boolean(vapidPublicKey && vapidPrivateKey);
    if (webPushConfigured) {
      try {
        webpush.setVapidDetails(vapidSubject, vapidPublicKey!, vapidPrivateKey!);
      } catch (vapidError) {
        // Keep in-app notifications working even if Web Push credentials are invalid.
        webPushConfigured = false;
        console.error("VAPID configuration is invalid; native push is disabled for this invocation.", vapidError);
      }
    }

    // Native push requires explicit per-user consent.
    const isPushAllowed = async (recipientId: string) => {
      const { data: preference, error } = await admin
        .from("user_push_preferences")
        .select("consent_status")
        .eq("user_id", recipientId)
        .maybeSingle();
      if (error) throw new Error("Could not verify recipient push preference.");
      return preference?.consent_status === "enabled";
    };

    const logPushDebug = (action: string, bookingId: string, resolvedRecipientUserIds: string[], found: number, sent: number, failed: number, expired: number) => {
      console.log("push-debug", { action, bookingId, resolvedRecipientUserIds, found, sent, failed, expired });
    };
    const deliverWebPush = async (recipientId: string, payload: Record<string, unknown>, action: string, bookingId: string, resolvedRecipientUserIds: string[]) => {
      if (!webPushConfigured) {
        logPushDebug(action, bookingId, resolvedRecipientUserIds, 0, 0, 0, 0);
        return { found: 0, sent: 0, failed: 0, expired: 0, subscriptionsFound: 0, skipped: "vapid_not_configured" };
      }
      const { data: subscriptions, error } = await admin.from("user_push_subscriptions")
        .select("id,endpoint,p256dh,auth").eq("user_id", recipientId).eq("provider", "webpush");
      if (error) {
        console.warn("Could not load native push subscriptions:", error);
        logPushDebug(action, bookingId, resolvedRecipientUserIds, 0, 0, 1, 0);
        return { found: 0, sent: 0, failed: 1, expired: 0, subscriptionsFound: 0, error: "subscription_lookup_failed" };
      }
      const allRows = subscriptions || [];
      const rows = allRows.filter((row: any) => row.endpoint && row.p256dh && row.auth);
      const malformed = allRows.length - rows.length;
      const outcomes = await Promise.allSettled(rows.map(async (row: any) => {
        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify(payload),
            { TTL: 86400 }
          );
          return "sent";
        } catch (error) {
          const statusCode = Number((error as any)?.statusCode || 0);
          if (statusCode === 403 || statusCode === 404 || statusCode === 410) {
            const { error: deleteError } = await admin.from("user_push_subscriptions").delete().eq("id", row.id);
            if (deleteError) console.warn("Could not prune expired push subscription:", deleteError);
            return "expired";
          }
          console.warn("Native Web Push delivery failed:", statusCode, error);
          return "failed";
        }
      }));
      const sent = outcomes.filter((item) => item.status === "fulfilled" && item.value === "sent").length;
      const expired = outcomes.filter((item) => item.status === "fulfilled" && item.value === "expired").length;
      const rejected = outcomes.filter((item) => item.status === "rejected").length;
      const failed = malformed + rejected + outcomes.filter((item) => item.status === "fulfilled" && item.value === "failed").length;
      const found = allRows.length;
      logPushDebug(action, bookingId, resolvedRecipientUserIds, found, sent, failed, expired);
      return { found, sent, failed, expired, subscriptionsFound: found, attempted: rows.length };
    };

    const body = await req.json();
    console.info("send-booking-notification request received.", { action: body?.action === "decision" ? "decision" : "new_booking", booking_type: String(body?.booking_type || "").toLowerCase(), booking_id_present: Boolean(body?.booking_id) });
    const bookingId = String(body?.booking_id || "");
    const bookingType = String(body?.booking_type || "").toLowerCase();
    const action = String(body?.action || "new_booking");
    console.log("notification-request", { action, bookingId, bookingType, callerId });
    console.log("push-debug", { action, bookingId, resolvedRecipientUserIds: [], subscriptionsFound: 0, deliveredCount: 0 });

    if (body?.action === "test_push") {
      const allowed = await isPushAllowed(callerId);
      if (!allowed) return json({ error: "Enable push notifications for this account before sending a test." }, 409);
      const title = "TourSetu Test Push";
      const message = "Your device received a test notification from TourSetu.";
      const delivery = await deliverWebPush(callerId, { title, body: message, url: `${appUrl}/signin`, tag: `toursetu-test-${callerId}-${Date.now()}`, data: { type: "test_push" } }, action, "", [callerId]);
      return json({ success: true, event: "test_push", recipient_user_id: callerId, push_sent: delivery.sent > 0, push_delivery: delivery });
    }

    if (body?.action === "payment_confirmed") {
      if (!bookingId || !["agency", "hotel", "driver"].includes(bookingType)) return json({ error: "A valid booking_id and booking_type are required" }, 400);
      const { data: adminRecord, error: adminCheckError } = await admin.from("toursetu_admin_users").select("user_id").eq("user_id", callerId).maybeSingle();
      if (adminCheckError || !adminRecord) return json({ error: "Admin access required" }, 403);
      let customerId = "", vendorId = "", bookingLabel = "";
      if (bookingType === "agency") {
        const { data: booking, error } = await admin.from("agency_package_bookings").select("id,customer_id,agency_id,package_title,payment_status").eq("id", bookingId).eq("payment_status", "confirmed").maybeSingle();
        if (error) return json({ error: "Could not verify agency commission payment" }, 500);
        if (!booking) return json({ error: "Agency commission payment is not confirmed" }, 409);
        customerId = String(booking.customer_id || ""); vendorId = String(booking.agency_id || ""); bookingLabel = booking.package_title || "agency package";
      } else if (bookingType === "hotel") {
        const { data: booking, error } = await admin.from("hotel_bookings").select("id,customer_id,hotel_name,room_type,room_category_id,manual_upi_status").eq("id", bookingId).eq("manual_upi_status", "paid").maybeSingle();
        if (error) return json({ error: "Could not verify hotel commission payment" }, 500);
        if (!booking) return json({ error: "Hotel commission payment is not confirmed" }, 409);
        const { data: category, error: categoryError } = await admin.from("room_categories").select("hotel_id").eq("id", booking.room_category_id).maybeSingle();
        if (categoryError || !category?.hotel_id) return json({ error: "Hotel recipient lookup failed" }, 500);
        const { data: hotel, error: hotelError } = await admin.from("hotels").select("owner_id").eq("hotel_id", category.hotel_id).maybeSingle();
        if (hotelError || !hotel?.owner_id) return json({ error: "Hotel owner lookup failed" }, 500);
        customerId = String(booking.customer_id || ""); vendorId = String(hotel.owner_id);
        bookingLabel = [booking.hotel_name, booking.room_type].filter(Boolean).join(" — ") || "hotel booking";
      } else {
        const { data: booking, error } = await admin.from("driver_service_requests").select("id,customer_id,driver_id,trip_details,utr_status,payment_status").eq("id", bookingId).eq("utr_status", "paid").eq("payment_status", "paid").maybeSingle();
        if (error) return json({ error: "Could not verify taxi commission payment" }, 500);
        if (!booking) return json({ error: "Taxi commission payment is not confirmed" }, 409);
        customerId = String(booking.customer_id || ""); vendorId = String(booking.driver_id || "");
        const trip = booking.trip_details && typeof booking.trip_details === "object" ? booking.trip_details : {};
        bookingLabel = [trip.starting_location, trip.tour_destination].filter(Boolean).join(" → ") || "taxi booking";
      }
      if (!customerId || !vendorId) return json({ error: "Customer or vendor recipient is missing" }, 422);
      const resolvedRecipientUserIds = [...new Set([customerId, vendorId])];
      const results = await Promise.all(resolvedRecipientUserIds.map(async recipientId => {
        const isCustomer = recipientId === customerId;
        const title = isCustomer ? "✅ TourSetu Commission Payment Confirmed" : "✅ Customer Commission UTR Verified";
        const message = isCustomer ? `Your 15% TourSetu commission payment for ${bookingLabel} has been verified. Your booking payment is confirmed.` : `The customer's 15% TourSetu commission UTR for ${bookingLabel} has been verified. You can view the booking in your dashboard.`;
        const targetUrl = isCustomer ? `${appUrl}/signin?tab=customer-bookings` : `${appUrl}/signin?notification=payment&booking_type=${bookingType}&booking_id=${encodeURIComponent(bookingId)}`;
        const { data: inserted, error: inboxError } = await admin.from("user_notifications").upsert({ user_id: recipientId, event_key: `commission_payment_confirmed:${bookingType}:${bookingId}`, title, body: message, target_url: targetUrl.replace(appUrl, ""), payload: { type: "commission_payment_confirmed", booking_type: bookingType, booking_id: bookingId } }, { onConflict: "user_id,event_key", ignoreDuplicates: true }).select("id");
        if (inboxError) throw new Error("Could not save commission payment notification.");
        if (!inserted?.length) return { user_id: recipientId, in_app_saved: false, push_sent: false, duplicate: true };
        if (!(await isPushAllowed(recipientId))) { logPushDebug(action, bookingId, resolvedRecipientUserIds, 0, 0, 0, 0); return { user_id: recipientId, in_app_saved: true, push_sent: false, push_skipped: "user_denied", push_delivery: { found: 0, sent: 0, failed: 0, expired: 0, skipped: "user_denied" } }; }
        const delivery = await deliverWebPush(recipientId, { title, body: message, url: targetUrl, tag: `commission-payment-${bookingType}-${bookingId}`, data: { type: "commission_payment_confirmed", booking_type: bookingType, booking_id: bookingId } }, action, bookingId, resolvedRecipientUserIds);
        return { user_id: recipientId, in_app_saved: true, push_sent: delivery.sent > 0, push_delivery: delivery };
      }));
      return json({ success: true, event: "payment_confirmed", recipients: results });
    }

    if (body?.action === "decision") {
      if (!bookingId || !["agency", "hotel", "driver"].includes(bookingType)) {
        return json({ error: "A valid booking_id and booking_type are required" }, 400);
      }
      let bookingStatus = "";
      let customerId = "";
      let vendorId = "";
      let title = "";
      let message = "";
      let targetUrl = `${appUrl}/signin`;
      if (bookingType === "agency") {
        const { data: booking, error } = await admin.from("bookings")
          .select("id,customer_id,agency_id,status,package_title").eq("id", bookingId).single();
        if (error || !booking) return json({ error: "Booking not found" }, 404);
        customerId = String(booking.customer_id || "");
        vendorId = String(booking.agency_id || "");
        bookingStatus = String(booking.status || "").toLowerCase();
        targetUrl = `${appUrl}/signin?tab=customer-bookings`;
        message = `Your request for ${booking.package_title || "the agency package"} was `;
      } else if (bookingType === "hotel") {
        const { data: booking, error } = await admin.from("hotel_bookings")
          .select("id,customer_id,room_category_id,hotel_name,booking_status").eq("id", bookingId).single();
        if (error || !booking) return json({ error: "Hotel booking not found" }, 404);
        const { data: category } = await admin.from("room_categories").select("hotel_id").eq("id", booking.room_category_id).single();
        const { data: hotel } = await admin.from("hotels").select("owner_id").eq("hotel_id", category?.hotel_id).single();
        customerId = String(booking.customer_id || "");
        vendorId = String(hotel?.owner_id || "");
        bookingStatus = String(booking.booking_status || "").toLowerCase();
        targetUrl = `${appUrl}/signin?tab=customer-bookings`;
        message = `Your stay request at ${booking.hotel_name || "the hotel"} was `;
      } else {
        const { data: booking, error } = await admin.from("driver_service_requests")
          .select("id,customer_id,driver_id,status,trip_details").eq("id", bookingId).single();
        if (error || !booking) return json({ error: "Taxi booking request not found" }, 404);
        customerId = String(booking.customer_id || "");
        vendorId = String(booking.driver_id || "");
        bookingStatus = String(booking.status || "").toLowerCase();
        targetUrl = `${appUrl}/signin?tab=customer-bookings`;
        const trip = booking.trip_details && typeof booking.trip_details === "object" ? booking.trip_details : {};
        message = `Your taxi request${trip.tour_destination ? " to " + trip.tour_destination : ""} was `;
      }
      if (!customerId || vendorId !== callerId) return json({ error: "Forbidden" }, 403);
      const approved = ["confirmed", "approved", "accepted"].includes(bookingStatus);
      const denied = ["rejected", "denied", "declined"].includes(bookingStatus);
      if (!approved && !denied) return json({ error: "Booking is not in a final decision state" }, 409);
      title = approved ? "✅ Booking Request Approved" : "Booking Request Declined";
      message += approved
        ? "approved. Please complete the 15% TourSetu platform commission UPI payment to continue."
        : "declined by the service provider.";
      const eventKey = `booking_decision:${bookingType}:${bookingId}:${bookingStatus}`;
      const { error: inboxError } = await admin.from("user_notifications").upsert({
        user_id: customerId, event_key: eventKey, title, body: message,
        target_url: targetUrl,
        payload: { type: "booking_decision", booking_type: bookingType, booking_id: bookingId, status: bookingStatus }
      }, { onConflict: "user_id,event_key", ignoreDuplicates: true });
      if (inboxError) return json({ error: "Could not save booking decision notification." }, 500);
      if (!(await isPushAllowed(customerId))) {
        logPushDebug(action, bookingId, [customerId], 0, 0, 0, 0);
        return json({ success: true, in_app_saved: true, push_sent: false, push_skipped: "user_denied", push_delivery: { found: 0, sent: 0, failed: 0, expired: 0, skipped: "user_denied" } });
      }
      const delivery = await deliverWebPush(customerId, {
        title, body: message, url: targetUrl, tag: `booking-decision-${bookingType}-${bookingId}`,
        data: { type: "booking_decision", booking_type: bookingType, booking_id: bookingId, status: bookingStatus }
      }, action, bookingId, [customerId]);
      return json({ success: true, in_app_saved: true, push_sent: delivery.sent > 0, push_delivery: delivery });
    }

    if (!bookingId || !["agency", "hotel", "driver"].includes(bookingType)) {
      return json({ error: "booking_id and booking_type are required" }, 400);
    }

    const resolveAuthUserId = async (role: "agency" | "hotel" | "driver", candidates: unknown[]) => {
      const ids = [...new Set(candidates.filter((value): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)))];
      if (!ids.length) return "";
      const { data: directProfiles, error: profileError } = await admin.from("profiles").select("id,role").in("id", ids);
      if (profileError) console.warn("Push recipient profile lookup failed:", profileError);
      const matchingProfile = (directProfiles || []).find((profile: any) => String(profile.role || "").toLowerCase() === role);
      if (matchingProfile?.id) return String(matchingProfile.id);
      if (role === "driver") {
        const { data: drivers, error } = await admin.from("driver_profiles").select("user_id").in("user_id", ids);
        if (error) console.warn("Driver auth-user lookup failed:", error);
        const driverUserId = drivers?.[0]?.user_id;
        if (driverUserId) return String(driverUserId);
      }
      if (role === "hotel") {
        const { data: hotels, error } = await admin.from("hotels").select("owner_id").in("owner_id", ids);
        if (error) console.warn("Hotel owner lookup failed:", error);
        const ownerId = hotels?.[0]?.owner_id;
        if (ownerId) return String(ownerId);
      }
      // Some legacy rows already store auth.users.id even when profile role is missing.
      if ((directProfiles || []).length === 1) return String(directProfiles[0].id);
      return "";
    };

    let targetUserId = "";
    let title = "";
    let message = "";
    let url = appUrl;

    if (bookingType === "driver") {
      const { data: booking, error } = await admin
        .from("driver_service_requests")
        .select("id, customer_id, driver_id, vehicle_id, trip_details, driver_base_amount, platform_commission_amount, customer_total_amount")
        .eq("id", bookingId)
        .single();
      if (error || !booking) return json({ error: "Taxi booking request not found" }, 404);
      if (String(booking.customer_id) !== callerId) return json({ error: "Forbidden" }, 403);
      const { data: vehicle } = booking.vehicle_id ? await admin.from("driver_vehicles").select("driver_id").eq("id", booking.vehicle_id).maybeSingle() : { data: null };
      targetUserId = await resolveAuthUserId("driver", [booking.driver_id, vehicle?.driver_id]);
      if (!targetUserId) return json({ error: "Could not resolve the driver's auth.users.id from driver_profiles/driver_vehicles" }, 422);
      title = "🚕 New Taxi Booking Request";
      const trip = booking.trip_details && typeof booking.trip_details === "object" ? booking.trip_details : {};
      message = `A customer sent a taxi request${trip.starting_location ? " from " + trip.starting_location : ""}${trip.tour_destination ? " to " + trip.tour_destination : ""}.`;
      url = `${appUrl}/driver.html?notification=booking&booking_type=driver&booking_id=${encodeURIComponent(booking.id)}`;
    } else if (bookingType === "agency") {
      const { data: booking, error } = await admin
        .from("bookings")
        .select("id, customer_id, customer_email, customer_phone, travel_date, total_price, package_title, agency_id, package_id")
        .eq("id", bookingId)
        .single();

      if (error || !booking) return json({ error: "Booking not found" }, 404);
      if (String(booking.customer_id) !== callerId) return json({ error: "Forbidden" }, 403);
      let packageAgencyId: string | null = null;
      if (booking.package_id) {
        const packageId = Number(booking.package_id);
        if (Number.isFinite(packageId)) {
          const { data: pkg, error: packageError } = await admin.from("packages").select("agency_id").eq("id", packageId).maybeSingle();
          if (packageError) console.warn("Package agency lookup failed:", packageError);
          packageAgencyId = pkg?.agency_id ? String(pkg.agency_id) : null;
        }
      }
      targetUserId = await resolveAuthUserId("agency", [booking.agency_id, packageAgencyId]);
      if (!targetUserId) return json({ error: "Could not resolve the agency owner's auth.users.id from booking/package/profile records" }, 422);
      title = "🔔 New Booking Request";
      message = `A customer has sent you a new booking request for ${booking.package_title || "your tour package"}.`;
      url = `${appUrl}?notification=booking&booking_type=agency&booking_id=${encodeURIComponent(booking.id)}`;
    } else {
      const { data: booking, error } = await admin
        .from("hotel_bookings")
        .select("id, customer_id, hotel_name, room_type, check_in_date, check_out_date, rooms_booked, total_amount, room_category_id")
        .eq("id", bookingId)
        .single();

      if (error || !booking) return json({ error: "Hotel booking not found" }, 404);
      if (String(booking.customer_id) !== callerId) return json({ error: "Forbidden" }, 403);
      if (!booking.room_category_id) return json({ error: "Hotel room category not found" }, 422);

      const { data: category, error: categoryError } = await admin
        .from("room_categories")
        .select("hotel_id")
        .eq("id", booking.room_category_id)
        .single();

      if (categoryError || !category?.hotel_id) return json({ error: "Hotel recipient not found" }, 422);

      const { data: hotel, error: hotelError } = await admin
        .from("hotels")
        .select("owner_id, hotel_name")
        .eq("hotel_id", category.hotel_id)
        .single();

      if (hotelError || !hotel?.owner_id) return json({ error: "Hotel owner recipient not found" }, 422);

      targetUserId = await resolveAuthUserId("hotel", [hotel.owner_id]);
      if (!targetUserId) return json({ error: "Could not resolve the hotel owner's auth.users.id from hotels.owner_id/profiles" }, 422);
      title = "🏨 New Hotel Booking Request";
      message = `A customer has requested ${booking.rooms_booked || 1} room(s) at ${booking.hotel_name || hotel.hotel_name || "your hotel"}.`;
      url = `${appUrl}?notification=booking&booking_type=hotel&booking_id=${encodeURIComponent(booking.id)}`;
    }

    // Persist a server-authored inbox entry before attempting push delivery.
    // The event key makes client retries idempotent.
    const { error: inboxError } = await admin.from("user_notifications").upsert({
      user_id: targetUserId,
      event_key: `booking_request:${bookingType}:${bookingId}`,
      title,
      body: message,
      target_url: url.replace(appUrl, ""),
      payload: { type: "booking_request", booking_type: bookingType, booking_id: bookingId },
    }, { onConflict: "user_id,event_key", ignoreDuplicates: true });
    if (inboxError) {
      console.error("Could not persist booking notification:", inboxError);
      return json({ error: "Could not save booking notification." }, 500);
    }

    if (!(await isPushAllowed(targetUserId))) {
      logPushDebug(action, bookingId, [targetUserId], 0, 0, 0, 0);
      return json({ success: true, in_app_saved: true, push_sent: false, push_skipped: "user_denied", push_delivery: { found: 0, sent: 0, failed: 0, expired: 0, skipped: "user_denied" }, recipient_user_id: targetUserId });
    }
    const delivery = await deliverWebPush(targetUserId, {
      title, body: message, url, tag: `booking-request-${bookingType}-${bookingId}`,
      data: { type: "booking_request", booking_type: bookingType, booking_id: bookingId }
    }, action, bookingId, [targetUserId]);
    return json({ success: true, in_app_saved: true, recipient_user_id: targetUserId, delivered_to_subscriber: delivery.sent > 0, push_delivery: delivery });
  } catch (error) {
    console.error("send-booking-notification error:", error);
    return json({ error: error instanceof Error ? error.message : "Internal server error" }, 500);
  }
});
