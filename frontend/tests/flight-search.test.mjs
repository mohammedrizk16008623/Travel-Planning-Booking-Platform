import assert from "node:assert/strict";
import test from "node:test";
import { backendSearchQuery, normalizeFlightSearch, validateFlightSearch } from "../src/features/flights/search.ts";
test("one-way flight parameters normalize to the backend contract", () => { const search = normalizeFlightSearch({ from: "cai", to: "lhr", depart: "2027-03-08", adults: "2" }); const query = new URLSearchParams(backendSearchQuery(search)); assert.equal(query.get("departureAirport"), "CAI"); assert.equal(query.get("arrivalAirport"), "LHR"); assert.equal(query.get("adults"), "2"); });
test("one-way search rejects the same airport", () => { const search = normalizeFlightSearch({ from: "CAI", to: "CAI", depart: "2027-03-08" }); assert.deepEqual(validateFlightSearch(search), ["Departure and arrival airports must be different."]); });
