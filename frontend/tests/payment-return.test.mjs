import assert from "node:assert/strict";
import test from "node:test";
import { checkoutUrl, holdOver, kioskUrl, submittedPayment, trackSubmission } from "../src/features/flight-bookings/journey/paymentReturn.ts";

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

test("a phone waits on the check-out page with the payment and Stripe's answer", () => {
  const page = `/checkout/flight/${booking}/payment?payment_id=${payment}`;
  assert.equal(checkoutUrl(booking, payment), page);
  assert.equal(checkoutUrl(booking, payment, "?booking=x&redirect_status=succeeded&payment_intent_client_secret=s"), `${page}&redirect_status=succeeded`);
});

test("no card is taken once the hold has run out", () => {
  const end = "2026-12-12T10:00:00.000Z";
  assert.equal(holdOver(end, Date.parse(end) - 1), false);
  assert.equal(holdOver(end, Date.parse(end)), true);
  assert.equal(holdOver(null), false);
});
