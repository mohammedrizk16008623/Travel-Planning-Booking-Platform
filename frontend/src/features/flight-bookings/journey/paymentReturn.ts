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

export function submittedPayment(bookingId: string) {
  try {
    const id = sessionStorage.getItem(key(bookingId));
    return id && /^[a-f\d]{24}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}
