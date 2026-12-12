import assert from "node:assert/strict";
import test from "node:test";
import { kioskUrl, submittedPayment, trackSubmission } from "../src/features/flight-bookings/journey/paymentReturn.ts";

const booking = "507f1f77bcf86cd799439011";
const payment = "507f1f77bcf86cd799439012";

test("the card return and a cached Back navigation resume the same submitted payment", (t) => {
  const values = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete globalThis.sessionStorage;
  });

  assert.equal(kioskUrl(booking, submittedPayment(booking)), `/flight-bookings/new?booking=${booking}`);
  trackSubmission(booking, payment);
  assert.equal(kioskUrl(booking, submittedPayment(booking)), `/flight-bookings/new?booking=${booking}&payment_id=${payment}`);
  assert.equal(submittedPayment("other"), null);
  trackSubmission(booking, null);
  assert.equal(submittedPayment(booking), null);
});

test("disabled storage does not prevent a normal Stripe return", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("Unavailable"); } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete globalThis.sessionStorage;
  });
  trackSubmission(booking, payment);
  assert.equal(submittedPayment(booking), null);
  assert.equal(kioskUrl(booking, payment), `/flight-bookings/new?booking=${booking}&payment_id=${payment}`);
});
