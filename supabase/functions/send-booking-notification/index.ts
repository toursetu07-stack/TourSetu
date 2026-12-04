import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
    const oneSignalAppId = "1d58b571-868b-4b5b-b370-cd417cac6c28";
    const oneSignalRestApiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
    const requestOrigin = req.headers.get("origin") || "";
    const appUrl = (Deno.env.get("TOURSETU_APP_URL") || requestOrigin || "https://toursetu.in").replace(/\/$/, "");

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !oneSignalRestApiKey) {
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

    // Missing preference rows preserve legacy subscribers; an explicit deny is fail-closed.
    const isPushAllowed = async (recipientId: string) => {
      const { data: preference, error } = await admin
        .from("user_push_preferences")
        .select("consent_status")
        .eq("user_id", recipientId)
        .maybeSingle();
      if (error) throw new Error("Could not verify recipient push preference.");
      return preference?.consent_status !== "denied";
    };

    const body = await req.json();
    const bookingId = String(body?.booking_id || "");
    const bookingType = String(body?.booking_type || "").toLowerCase();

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
        return json({ success: true, in_app_saved: true, push_sent: false, push_skipped: "user_denied" });
      }
      const push = await fetch("https://onesignal.com/api/v1/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Basic ${oneSignalRestApiKey}` },
        body: JSON.stringify({
          app_id: oneSignalAppId, include_aliases: { external_id: [customerId] }, target_channel: "push",
          headings: { en: title }, contents: { en: message }, web_url: targetUrl,
          data: { type: "booking_decision", booking_type: bookingType, booking_id: bookingId, status: bookingStatus }
        })
      });
      const pushData = await push.json().catch(() => ({}));
      return json({ success: true, in_app_saved: true, push_sent: push.ok && Boolean(pushData?.id) });
    }

    if (!bookingId || !["agency", "hotel", "driver"].includes(bookingType)) {
      return json({ error: "booking_id and booking_type are required" }, 400);
    }

    let targetUserId = "";
    let title = "";
    let message = "";
    let url = appUrl;

    if (bookingType === "driver") {
      const { data: booking, error } = await admin
        .from("driver_service_requests")
        .select("id, customer_id, driver_id, trip_details, driver_base_amount, platform_commission_amount, customer_total_amount")
        .eq("id", bookingId)
        .single();
      if (error || !booking) return json({ error: "Taxi booking request not found" }, 404);
      if (String(booking.customer_id) !== callerId) return json({ error: "Forbidden" }, 403);
      if (!booking.driver_id) return json({ error: "Driver recipient not found" }, 422);
      targetUserId = String(booking.driver_id);
      title = "🚕 New Taxi Booking Request";
      const trip = booking.trip_details && typeof booking.trip_details === "object" ? booking.trip_details : {};
      message = `A customer sent a taxi request${trip.starting_location ? " from " + trip.starting_location : ""}${trip.tour_destination ? " to " + trip.tour_destination : ""}.`;
      url = `${appUrl}/driver.html?notification=booking&booking_type=driver&booking_id=${encodeURIComponent(booking.id)}`;
    } else if (bookingType === "agency") {
      const { data: booking, error } = await admin
        .from("bookings")
        .select("id, customer_id, customer_email, customer_phone, travel_date, total_price, package_title, agency_id")
        .eq("id", bookingId)
        .single();

      if (error || !booking) return json({ error: "Booking not found" }, 404);
      if (String(booking.customer_id) !== callerId) return json({ error: "Forbidden" }, 403);
      if (!booking.agency_id) return json({ error: "Agency recipient not found" }, 422);

      targetUserId = String(booking.agency_id);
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

      targetUserId = String(hotel.owner_id);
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
      return json({ success: true, in_app_saved: true, push_sent: false, push_skipped: "user_denied" });
    }
    const oneSignalResponse = await fetch("https://onesignal.com/api/v1/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Basic ${oneSignalRestApiKey}`,
      },
      body: JSON.stringify({
        app_id: oneSignalAppId,
        include_aliases: { external_id: [targetUserId] },
        target_channel: "push",
        headings: { en: title },
        contents: { en: message },
        web_url: url,
        data: {
          type: "booking_request",
          booking_type: bookingType,
          booking_id: bookingId,
        },
      }),
    });

    const oneSignalData = await oneSignalResponse.json().catch(() => ({}));

    if (!oneSignalResponse.ok) {
      console.error("OneSignal API error:", oneSignalResponse.status, oneSignalData);
      return json({ error: "Push provider rejected the notification." }, 502);
    }

    return json({
      success: true,
      delivered_to_subscriber: Boolean(oneSignalData?.id),
    });
  } catch (error) {
    console.error("send-booking-notification error:", error);
    return json({ error: error instanceof Error ? error.message : "Internal server error" }, 500);
  }
});
