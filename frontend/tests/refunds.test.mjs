
import assert from "node:assert/strict";
import test from "node:test";

import {
  formatRefundMinor,
  formatRefundMajor,
  matchesBooking,
  refundExplanation,
} from "../src/features/refunds/types.ts";

const refund = {
  id: "507f1f77bcf86cd799439012",
  bookingType: "hotel",
  bookingId: "507f1f77bcf86cd799439011",
  paymentId: "507f1f77bcf86cd799439013",
  reason: "Cancellation",
  amountMinor: 12500,
  currency: "EGP",
  status: "Pending",
  stripeRefundId: null,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

test(
  "refund belonging to the requested booking is accepted",
  () => {
    assert.equal(
      matchesBooking(
        refund,
        "hotel",
        refund.bookingId,
        refund.id,
      ),
      true,
    );
  },
);

test(
  "refund belonging to another booking is rejected",
  () => {
    assert.equal(
      matchesBooking(
        refund,
        "hotel",
        "507f1f77bcf86cd799439014",
        refund.id,
      ),
      false,
    );
  },
);

test(
  "refund belonging to another booking type is rejected",
  () => {
    assert.equal(
      matchesBooking(
        refund,
        "flight",
        refund.bookingId,
        refund.id,
      ),
      false,
    );
  },
);

test(
  "refund with a mismatched refund ID is rejected",
  () => {
    assert.equal(
      matchesBooking(
        refund,
        "hotel",
        refund.bookingId,
        "507f1f77bcf86cd799439015",
      ),
      false,
    );
  },
);

test(
  "Stripe minor units are converted correctly",
  () => {
    const expected = new Intl.NumberFormat("en-EG", {
      style: "currency",
      currency: "EGP",
    }).format(125);

    assert.equal(
      formatRefundMinor(12500, "EGP"),
      expected,
    );
  },
);

test(
  "booking major units are not divided by 100",
  () => {
    const expected = new Intl.NumberFormat("en-EG", {
      style: "currency",
      currency: "EGP",
    }).format(125);

    assert.equal(
      formatRefundMajor(125, "EGP"),
      expected,
    );
  },
);

test(
  "every refund status has an explanation",
  () => {
    const statuses = [
      "Pending",
      "Refunded",
      "Failed",
      "None",
    ];

    for (const status of statuses) {
      const explanation = refundExplanation(status);

      assert.equal(typeof explanation, "string");
      assert.ok(explanation.length > 20);
    }
  },
);
