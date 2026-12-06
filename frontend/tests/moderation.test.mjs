import assert from "node:assert/strict";
import test from "node:test";
import { validDate, dateRangeError, pageNumber } from "../src/features/admin-moderation/format.ts";

test("date filters reject rolled-over calendar dates and reversed ranges", () => {
  assert.equal(validDate("2026-02-30"), false);
  assert.equal(validDate("2024-02-29"), true);
  assert.equal(validDate("2026-02-29"), false);
  assert.equal(dateRangeError("2026-12-06", "2026-12-06"), undefined);
  assert(dateRangeError("2026-12-07", "2026-12-06"));
});

test("pagination cannot send negative, fractional or unsafe pages", () => {
  for (const value of ["-1", "1.5", "Infinity", "9007199254740992", ["2"], undefined]) assert.equal(pageNumber(value), 1);
  assert.equal(pageNumber("3"), 3);
});
