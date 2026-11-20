// Shared constants and "ports" for flight bookings (FLT-19 .. FLT-29).

/**
 * Lifecycle from GEN-11 (same strings as hotel bookings):
 *   Pending Payment -> Confirmed -> Completed
 *   Pending Payment -> Expired            (hold timeout or failed payment)
 *   Confirmed       -> Cancelled          (user cancellation, FLT-26, or
 *                                          airline flight cancellation, FLT-06)
 */
export enum FlightBookingStatus {
  PENDING_PAYMENT = 'Pending Payment',
  CONFIRMED = 'Confirmed',
  COMPLETED = 'Completed',
  EXPIRED = 'Expired',
  CANCELLED = 'Cancelled',
}

export type RefundStatus = 'None' | 'Pending' | 'Refunded' | 'Failed';

export enum PassengerType {
  ADULT = 'adult',
  CHILD = 'child',
  INFANT = 'infant',
}

/** Same values as the itinerary flight search port (ITN-26). */
export enum CabinClass {
  ECONOMY = 'Economy',
  PREMIUM_ECONOMY = 'Premium Economy',
  BUSINESS = 'Business',
  FIRST = 'First',
}

/**
 * FLT-22: seats are held while the user enters passengers and pays.
 * ASSUMPTION: 10 minutes, the same as hotel rooms (HTL-18). Check the
 * requirements sheet and change this one constant if it says otherwise.
 */
export const HOLD_MINUTES = 10;

/** ASSUMPTION: at most 9 passengers per booking, as on most airlines. */
export const MAX_PASSENGERS = 9;

/**
 * Passenger types by age on the day of travel (ASSUMPTION, industry rule):
 * infant under 2, child 2 to 11, adult 12 and over. Infants sit on an
 * adult's lap, so they take no seat and each needs their own adult.
 */
export const CHILD_MIN_AGE = 2;
export const ADULT_MIN_AGE = 12;

/** GEN-05: page size 10 for every list. */
export const PAGE_SIZE = 10;

/**
 * Refund hook for the payments teammate (PAY-03). Same shape as the hotel
 * bookings RefundPort, so one implementation can serve both. When absent,
 * cancellations still work and the refund is recorded as 'Pending'.
 */
export const FLIGHT_REFUND_PORT = 'FLIGHT_REFUND_PORT';

export interface RefundPort {
  issueRefund(input: {
    bookingId: string;
    userId: string;
    amount: number;
    /** One refund per booking and reason; defaults to 'cancellation'. */
    reason?: string;
  }): Promise<{ status: 'Pending' | 'Refunded' | 'Failed'; refundId?: string }>;
}
