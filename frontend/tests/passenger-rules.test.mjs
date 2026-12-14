import assert from "node:assert/strict";
import test from "node:test";
import { emptyDraft, passengerBody, passengerErrors } from "../src/features/flight-bookings/passengerRules.ts";

const booking = (from, to) => ({
  policies: [{ baggage: { maxKgPerBag: 23 } }],
  segments: [{ origin: { countryCode: from }, destination: { countryCode: to }, departureLocal: { date: "2027-01-10" }, arrivalLocal: { date: "2027-01-10" } }],
});
const person = { ...emptyDraft("adult"), firstName: "Laila", lastName: "Hassan", dateOfBirth: "1994-03-12" };

test("FLT-19: every passenger gives a passport or ID number", () => {
  assert(passengerErrors(person, booking("EG", "EG")).passportNumber);
  assert(passengerErrors(person, booking("EG", "AE")).passportNumber);
  const withId = { ...person, passportNumber: "29501011234567" };
  assert.deepEqual(passengerErrors(withId, booking("EG", "EG")), {});
  // An ID with no expiry date is sent without one, never as an empty date
  assert.equal("passportExpiry" in passengerBody(withId), false);
});

test("FLT-12: the passenger type goes by the age on the day of the flight", () => {
  const error = (type, dateOfBirth) => passengerErrors({ ...person, type, dateOfBirth, passportNumber: "29501011234567" }, booking("EG", "EG")).dateOfBirth;
  assert(error("child", "1990-01-01"));
  assert(error("adult", "2015-01-11")); // still 11
  assert.equal(error("adult", "2015-01-10"), undefined); // 12 today
  assert.equal(error("child", "2025-01-10"), undefined); // 2 today
  assert.equal(error("infant", "2025-01-11"), undefined);
  assert(error("infant", "2025-01-10"));
});

test("FLT-19: crossing a border needs a passport that outlasts the trip", () => {
  const abroad = { ...person, passportNumber: "A1234567" };
  assert(passengerErrors(abroad, booking("EG", "AE")).passportExpiry);
  assert(passengerErrors({ ...abroad, passportExpiry: "2027-01-10" }, booking("EG", "AE")).passportExpiry);
  assert.deepEqual(passengerErrors({ ...abroad, passportExpiry: "2031-01-01" }, booking("EG", "AE")), {});
});
