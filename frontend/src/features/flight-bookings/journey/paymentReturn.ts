// A cached kiosk may come back through browser Back without Stripe's return
// query. Remember only the submitted payment ID in this tab, never a secret.
function key(bookingId: string) {
  return `flight-payment:${bookingId}`;
}

export function trackSubmission(bookingId: string, paymentId: string | null) {
  try {
    if (paymentId) sessionStorage.setItem(key(bookingId), paymentId);
    else sessionStorage.removeItem(key(bookingId));
  } catch {
    // Storage may be disabled. The normal return URL still carries the ID.
  }
}

export function kioskUrl(bookingId: string, paymentId?: string | null) {
  const q = new URLSearchParams({ booking: bookingId });
  if (paymentId) q.set("payment_id", paymentId);
  return `/flight-bookings/new?${q}`;
}

/**
 * FLT-22: whether a hold has run out by this device's clock. The card form
 * then stops taking cards; the backend decides for itself and refunds a
 * payment that still arrives late.
 */
export function holdOver(expiresAt: string | null | undefined, now = Date.now()) {
  return !!expiresAt && Date.parse(expiresAt) <= now;
}

/**
 * Where a phone (or reduced motion) waits for a payment sent from the kiosk's
 * card form: those get the classic pages, so the plain check-out page takes
 * over with the payment's id and Stripe's answer, when there is one.
 */
export function checkoutUrl(bookingId: string, paymentId: string, search = "") {
  const q = new URLSearchParams({ payment_id: paymentId });
  const answer = new URLSearchParams(search).get("redirect_status");
  if (answer) q.set("redirect_status", answer);
  return `/checkout/flight/${bookingId}/payment?${q}`;
}

export function submittedPayment(bookingId: string) {
  try {
    const id = sessionStorage.getItem(key(bookingId));
    return id && /^[a-f\d]{24}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}
