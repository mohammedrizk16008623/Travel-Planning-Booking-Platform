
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
  bookingType: BookingType;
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
