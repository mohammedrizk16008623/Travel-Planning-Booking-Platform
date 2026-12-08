
/**
 * PAY-03 — Refund Status
 *
 * GET /api/refunds/:id returns this response.
 * Monetary amounts in this response use minor currency units.
 */

export type RefundStatus =
  | "Pending"
  | "Refunded"
  | "Failed";

export type BookingRefundStatus =
  | RefundStatus
  | "None";

export interface RefundDetails {
  id: string;

  bookingType: "hotel" | "flight";
  bookingId: string;

  paymentId: string;

  reason: string;

  amountMinor: number;
  currency: string;

  status: RefundStatus;

  stripeRefundId: string | null;

  createdAt: string;
  updatedAt: string;
}

/**
 * Refund summary embedded in booking details.
 *
 * Unlike RefundDetails.amountMinor,
 * this amount is expressed in major currency units.
 */
export interface BookingRefundSummary {
  percentage: number;
  amount: number;
  status: BookingRefundStatus;
  refundId: string | null;
}

/**
 * Explain the refund's current state.
 */
export function refundExplanation(
  status: BookingRefundStatus,
): string {
  switch (status) {
    case "Pending":
      return (
        "Your refund is being processed. " +
        "Check again later for its latest status."
      );

    case "Refunded":
      return (
        "Your refund was processed successfully. " +
        "Your payment provider determines when " +
        "the funds appear in your account."
      );

    case "Failed":
      return (
        "The refund could not be completed. " +
        "Contact support with your booking reference."
      );

    case "None":
      return (
        "No refund applies under the provider's " +
        "cancellation policy."
      );
  }
}

/**
 * Validate that the fetched refund belongs
 * to the booking currently being viewed.
 *
 * The backend also enforces ownership.
 */
export function matchesBooking(
  refund: RefundDetails,
  bookingType: "hotel" | "flight",
  bookingId: string,
  refundId: string,
): boolean {
  return (
    refund.id.toLowerCase() === refundId.toLowerCase() &&
    refund.bookingType === bookingType &&
    refund.bookingId.toLowerCase() === bookingId.toLowerCase()
  );
}

/**
 * Convert minor units to a formatted amount.
 *
 * PAY-04 currently defines EGP as the platform currency.
 */
export function formatRefundMinor(
  amountMinor: number,
  currency: string,
): string {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}

/**
 * Format an amount already expressed in major units.
 */
export function formatRefundMajor(
  amount: number,
  currency: string | null,
): string {
  if (!currency) {
    return amount.toFixed(2);
  }

  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency,
  }).format(amount);
}
