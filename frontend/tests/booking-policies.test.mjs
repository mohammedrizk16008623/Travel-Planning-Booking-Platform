
import assert from "node:assert/strict";
import test from "node:test";

import {
  canSubmitAcceptance,
  holdExpired,
  isBookingId,
  isBookingType,
} from "../src/features/booking-policies/types.ts";

const future = new Date(Date.now() + 600_000).toISOString();
const past = new Date(Date.now() - 600_000).toISOString();

function booking(overrides = {}) {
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
    policyVersion: "2026-11-20T10:00:00.000Z",
    accepted: false,
    acceptedAt: null,
    canAccept: true,
    ...overrides,
  };
}

test("only hotel and flight are valid booking types", () => {
  assert.equal(isBookingType("hotel"), true);
  assert.equal(isBookingType("flight"), true);
  assert.equal(isBookingType("car"), false);
});

test("booking identifiers must be valid MongoDB IDs", () => {
  assert.equal(
    isBookingId("507f1f77bcf86cd799439011"),
    true,
  );
  assert.equal(isBookingId("invalid-id"), false);
});

test("acceptance requires explicit checkbox consent", () => {
  assert.equal(
    canSubmitAcceptance(booking(), false, Date.now()),
    false,
  );

  assert.equal(
    canSubmitAcceptance(booking(), true, Date.now()),
    true,
  );
});

test("expired and absent holds cannot be accepted", () => {
  assert.equal(holdExpired(past, Date.now()), true);
  assert.equal(holdExpired(null, Date.now()), true);

  assert.equal(
    canSubmitAcceptance(
      booking({ holdExpiresAt: past }),
      true,
      Date.now(),
    ),
    false,
  );
});

test("confirmed and cancelled bookings cannot accept", () => {
  for (const status of ["Confirmed", "Cancelled"]) {
    assert.equal(
      canSubmitAcceptance(
        booking({ status }),
        true,
        Date.now(),
      ),
      false,
    );
  }
});

test("already accepted bookings cannot accept again", () => {
  assert.equal(
    canSubmitAcceptance(
      booking({ accepted: true }),
      true,
      Date.now(),
    ),
    false,
  );
});

test("missing policy details block acceptance", () => {
  assert.equal(
    canSubmitAcceptance(
      booking({ hotelPolicy: undefined }),
      true,
      Date.now(),
    ),
    false,
  );

  assert.equal(
    canSubmitAcceptance(
      booking({
        bookingType: "flight",
        hotelPolicy: undefined,
        flightPolicies: [],
        policyVersion: null,
      }),
      true,
      Date.now(),
    ),
    false,
  );
});

test("flight acceptance requires segment policies", () => {
  assert.equal(
    canSubmitAcceptance(
      booking({
        bookingType: "flight",
        hotelPolicy: undefined,
        flightPolicies: [
          {
            flightNumber: "EA101",
            airlineName: "Example Air",
            baggage: {
              includedBags: 1,
              maxKgPerBag: 23,
              extraBagPrice: 50,
              maxExtraBags: 2,
            },
            cancellationTiers: [],
          },
        ],
        policyVersion: null,
      }),
      true,
      Date.now(),
    ),
    true,
  );
});
