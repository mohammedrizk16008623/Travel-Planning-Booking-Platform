
import assert from "node:assert/strict";
import test from "node:test";

import {
  canStartPayment,
  paymentAfterCard,
  paymentConfirmed,
  paymentNeedsAttention,
  formatPaymentAmount,
} from "../src/features/payments/types.ts";

const now = Date.now();
const future = new Date(now + 600_000).toISOString();
const past = new Date(now - 600_000).toISOString();

function policies(overrides = {}) {
  return {
    bookingType: "hotel",
    bookingId: "507f1f77bcf86cd799439011",
    status: "Pending Payment",
    holdExpiresAt: future,
    hotelPolicy: {
      checkInTime: "14:00",
      checkOutTime: "11:00",
      cancellationTiers: [],
    },
    policyVersion: null,
    accepted: true,
    acceptedAt: new Date(now).toISOString(),
    canAccept: false,
    ...overrides,
  };
}

function payment(overrides = {}) {
  return {
    paymentId: "507f1f77bcf86cd799439012",
    bookingType: "hotel",
    bookingId: "507f1f77bcf86cd799439011",
    amountMinor: 150000,
    currency: "EGP",
    status: "processing",
    bookingConfirmationStatus: "pending",
    refundStatus: "not_required",
    ...overrides,
  };
}

test("accepted active booking can initiate payment", () => {
  assert.equal(
    canStartPayment(policies(), now),
    true,
  );
});

test("payment requires accepted policies", () => {
  assert.equal(
    canStartPayment(
      policies({ accepted: false }),
      now,
    ),
    false,
  );
});

test("expired holds prevent payment", () => {
  assert.equal(
    canStartPayment(
      policies({ holdExpiresAt: past }),
      now,
    ),
    false,
  );
});

test("missing booking hold prevents payment", () => {
  assert.equal(
    canStartPayment(
      policies({ holdExpiresAt: null }),
      now,
    ),
    false,
  );
});

test("only pending-payment bookings can initiate payment", () => {
  for (const status of [
    "Confirmed",
    "Cancelled",
    "Expired",
  ]) {
    assert.equal(
      canStartPayment(
        policies({ status }),
        now,
      ),
      false,
    );
  }
});

test("processing payment does not confirm booking", () => {
  assert.equal(
    paymentConfirmed(payment()),
    false,
  );
});

test("Stripe success alone is not booking confirmation", () => {
  assert.equal(
    paymentConfirmed(
      payment({
        status: "succeeded",
        bookingConfirmationStatus: "pending",
      }),
    ),
    false,
  );
});

test("verified booking confirmation completes checkout", () => {
  assert.equal(
    paymentConfirmed(
      payment({
        status: "succeeded",
        bookingConfirmationStatus: "confirmed",
      }),
    ),
    true,
  );
});

test("failed and reconciliation states need attention", () => {
  assert.equal(
    paymentNeedsAttention("failed"),
    true,
  );
  assert.equal(
    paymentNeedsAttention("reconciliation_required"),
    true,
  );
  assert.equal(
    paymentNeedsAttention("reconciling"),
    true,
  );
  assert.equal(
    paymentNeedsAttention("processing"),
    false,
  );
});

test("currency formatting converts minor units", () => {
  const expected = new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
  }).format(1500);

  assert.equal(
    formatPaymentAmount(150000, "EGP"),
    expected,
  );
});

test("a card taken after a declined one is processing, not failed", () => {
  const failed = payment({ status: "failed" });
  assert.equal(paymentAfterCard(failed, true).status, "processing");
  assert.equal(paymentAfterCard(failed, false).status, "failed");
  const paid = payment({ status: "succeeded" });
  assert.equal(paymentAfterCard(paid, true), paid);
});
