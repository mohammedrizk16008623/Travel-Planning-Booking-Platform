import { BookingType } from '../schemas/payment.schema';
import { BookingRefundStatus } from './booking-refund.schema';

/**
 * FLT-27, PAY-03: a flight booking can be paid with more than one charge (the
 * booking, then the fare difference of a dearer change), and Stripe refunds
 * each charge separately. A refund bigger than one charge is therefore kept
 * as several BookingRefund rows: 'cancellation', 'cancellation#2', and so on.
 * To the traveller and the booking they are one refund.
 */
export function partReason(reason: string, part: number): string {
  return part === 0 ? reason : `${reason}#${part + 1}`;
}

/** 'change:0#2' is a part of the refund for 'change:0'. */
export function baseReason(reason: string): string {
  return reason.replace(/#\d+$/, '');
}

/** Matches every part of the refund that `reason` belongs to. */
export function refundPartsFilter(refund: {
  bookingType: BookingType;
  bookingId: string;
  reason: string;
}) {
  const base = baseReason(refund.reason);
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    bookingType: refund.bookingType,
    bookingId: refund.bookingId,
    reason: { $regex: `^${escaped}(#\\d+)?$` },
  };
}

/** Refunded once every part is; Failed as soon as one part needs support. */
export function publicRefundStatus(
  statuses: readonly BookingRefundStatus[],
): 'Pending' | 'Refunded' | 'Failed' {
  if (statuses.includes(BookingRefundStatus.FAILED)) return 'Failed';
  return statuses.length > 0 &&
    statuses.every((status) => status === BookingRefundStatus.SUCCEEDED)
    ? 'Refunded'
    : 'Pending';
}
