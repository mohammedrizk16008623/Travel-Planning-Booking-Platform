import assert from "node:assert/strict";
import test from "node:test";
import { changeQuote } from "../src/features/flight-bookings/change-quote.ts";

const passenger = { extraBags: 1, extraBagsWeightKg: 17 };
const cabin = {
  totalFare: 950,
  baggage: { extraBagPrice: 200, maxExtraBags: 2, maxKgPerBag: 20 },
};

test("FLT-27 uses the replacement bag price even when it reverses the fare difference", () => {
  // Paid 1000 + 100. The replacement costs 950 + 200.
  assert.equal(changeQuote(cabin, [passenger], 1100).difference, 50);
  assert.equal(changeQuote(cabin, [], 1000).difference, -50);
});

test("FLT-27 checks each passenger against the new cabin limits", () => {
  assert.ok(changeQuote(cabin, [{ ...passenger, extraBags: 3 }], 1100).blocked);
  assert.ok(changeQuote(cabin, [{ ...passenger, extraBagsWeightKg: 21 }], 1100).blocked);
  assert.equal(changeQuote(cabin, [passenger], 1100).blocked, undefined);
});
