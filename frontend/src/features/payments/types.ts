
import type {
  BookingPolicies,
  BookingType,
} from "@/features/booking-policies/types";

export type PaymentStatus =
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | "canceled"
  | "reconciliation_required"
  | "reconciling";

export type BookingConfirmationStatus =
  | "not_required"
  | "pending"
  | "confirmed";

export interface PaymentSession {
  paymentId: string;
  paymentIntentId: string;
  clientSecret: string;
  status: string;
}

export interface PaymentDetails {
  paymentId: string;
  /** "flight_change": the fare difference of a flight change (FLT-27) */
  bookingType: BookingType | "flight_change";
  bookingId: string;
  amountMinor: number;
  currency: string;
  status: PaymentStatus;
  bookingConfirmationStatus: BookingConfirmationStatus;
  refundStatus: string;
}

export function canStartPayment(
  policies: BookingPolicies,
  now: number,
): boolean {
  if (!policies.accepted || policies.status !== "Pending Payment") {
    return false;
  }

  if (!policies.holdExpiresAt) return false;

  const expiry = Date.parse(policies.holdExpiresAt);

  return Number.isFinite(expiry) && expiry > now;
}

export function paymentConfirmed(
  payment: PaymentDetails,
): boolean {
  return (
    payment.status === "succeeded" &&
    payment.bookingConfirmationStatus === "confirmed"
  );
}

/**
 * PAY-01: the payment as it stands once Stripe has taken the card. "failed"
 * is then what an earlier card left behind: Stripe's word on this one has not
 * reached the backend yet, so the payment is still being processed.
 */
export function paymentAfterCard(
  payment: PaymentDetails,
  accepted: boolean,
): PaymentDetails {
  return accepted && payment.status === "failed"
    ? { ...payment, status: "processing" }
    : payment;
}

/**
 * PAY-01, PAY-03: the charge went through but the booking could not be
 * confirmed (the hold ran out meanwhile), so the payment is being refunded
 * instead. Nothing more will happen to the booking: stop waiting for it.
 */
export function paymentRefundedInstead(payment: PaymentDetails): boolean {
  return (
    payment.status === "succeeded" &&
    payment.bookingConfirmationStatus !== "confirmed" &&
    payment.refundStatus !== "not_required"
  );
}

/** The refund of such a payment, in words */
export function refundStatusText(refundStatus: string): string {
  switch (refundStatus) {
    case "succeeded":
      return "The full amount was refunded to your card.";
    case "failed":
    case "reconciliation_required":
      return "The refund did not go through yet. Contact support with this payment's id; the money is not lost.";
    default:
      return "A full refund to your card is under way.";
  }
}

export function paymentNeedsAttention(
  status: PaymentStatus,
): boolean {
  return (
    status === "failed" ||
    status === "reconciliation_required" ||
    status === "reconciling"
  );
}

export function formatPaymentAmount(
  amountMinor: number,
  currency: string,
): string {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}
