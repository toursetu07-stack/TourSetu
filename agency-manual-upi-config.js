/* Public-only configuration. Set the real admin UPI ID before enabling collections. Never put Supabase service_role keys here. */
window.TOURSETU_MANUAL_UPI_CONFIG = window.TOURSETU_MANUAL_UPI_CONFIG || {
  upiId: "",
  payeeName: "TourSetu",
  qrPath: "/upi-qr.png"
};