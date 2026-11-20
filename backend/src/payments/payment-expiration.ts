
import type Stripe from 'stripe';

export type PaymentExpirationDecision =
  | 'attempt_cancellation'
  | 'already_canceled'
  | 'payment_succeeded'
  | 'reconciliation_required';

export function classifyPaymentIntentForExpiration(
  status: Stripe.PaymentIntent.Status,
): PaymentExpirationDecision {
  switch (status) {
    case 'requires_payment_method':
    case 'requires_confirmation':
    case 'requires_action':
    case 'requires_capture':
      return 'attempt_cancellation';

    case 'canceled':
      return 'already_canceled';

    case 'succeeded':
      return 'payment_succeeded';

    case 'processing':
      // Cancellation may be possible for certain payment methods,
      // but must be attempted with Stripe-specific error handling.
      return 'reconciliation_required';

    default:
      return 'reconciliation_required';
  }
}


export interface BookingExpirationState {
  bookingId: string;
  status: string;
  holdExpiresAt: Date;
}

export function isBookingSafelyExpired(
  booking: BookingExpirationState | null,
  expectedBookingId: string,
  now: Date = new Date(),
): boolean {
  if (!booking || booking.bookingId !== expectedBookingId) {
    return false;
  }

  if (booking.status !== 'Expired') {
    return false;
  }

  if (
    !(booking.holdExpiresAt instanceof Date) ||
    Number.isNaN(booking.holdExpiresAt.getTime())
  ) {
    return false;
  }

  return booking.holdExpiresAt.getTime() <= now.getTime();
}

