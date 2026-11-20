// Shared constants and "ports" for the hotel booking module (HTL-16 .. HTL-24).

/**
 * Lifecycle from GEN-11:
 *   Pending Payment -> Confirmed -> Completed
 *   Pending Payment -> Expired            (hold timeout)
 *   Confirmed       -> Cancelled          (user cancellation)
 *
 * IMPORTANT: HotelsService (HTL-05/06/08/15) queries the `hotelbookings`
 * collection directly using the exact strings 'Confirmed' and
 * 'Pending Payment', so these values must not be renamed.
 */
export enum HotelBookingStatus {
  PENDING_PAYMENT = 'Pending Payment',
  CONFIRMED = 'Confirmed',
  COMPLETED = 'Completed',
  EXPIRED = 'Expired',
  CANCELLED = 'Cancelled',
}

export type RefundStatus = 'None' | 'Pending' | 'Refunded' | 'Failed';

/** HTL-18: rooms are held together for 10 minutes while the user pays. */
export const HOLD_MINUTES = 10;

/** GEN-05: page size 10 for every list. */
export const PAGE_SIZE = 10;

/**
 * Optional hooks the payments / notifications teammates can plug in later
 * (provide these tokens in HotelBookingsModule). When they are absent the
 * booking logic still works: refunds stay 'Pending' and no notification is
 * sent.
 */
export const HOTEL_NOTIFICATIONS_PORT = 'HOTEL_NOTIFICATIONS_PORT';
export const HOTEL_REFUND_PORT = 'HOTEL_REFUND_PORT';

export interface NotificationsPort {
  notify(
    userId: string,
    notification: {
      type: string;
      title: string;
      message: string;
      data?: Record<string, unknown>;
    },
  ): Promise<void>;
}

export interface RefundPort {
  issueRefund(input: {
    bookingId: string;
    userId: string;
    amount: number;
    /** One refund per booking and reason; defaults to 'cancellation'. */
    reason?: string;
  }): Promise<{ status: 'Pending' | 'Refunded' | 'Failed'; refundId?: string }>;
}
