
import assert from "node:assert/strict";
import test from "node:test";

import {
  validateItinerary,
} from "../src/features/itineraries/validation.ts";

const valid = {
  title: "Two weeks in Egypt",
  countries: ["EG"],
  startDate: "2026-12-15",
};

test("accepts valid itinerary values", () => {
  assert.deepEqual(validateItinerary(valid), {});
});

test("rejects blank titles", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      title: "   ",
    }).title,
  );
});

test("rejects titles over 100 characters", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      title: "A".repeat(101),
    }).title,
  );
});

test("requires at least one country", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      countries: [],
    }).countries,
  );
});

test("rejects more than 50 countries", () => {
  const codes = [];

  for (let i = 0; i < 51; i++) {
    codes.push(
      String.fromCharCode(
        65 + Math.floor(i / 26),
        65 + (i % 26),
      ),
    );
  }

  assert.ok(
    validateItinerary({
      ...valid,
      countries: codes,
    }).countries,
  );
});

test("rejects duplicate country codes", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      countries: ["EG", "EG"],
    }).countries,
  );
});

test("rejects invalid country codes", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      countries: ["INVALID"],
    }).countries,
  );
});

test("rejects invalid calendar dates", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      startDate: "2026-02-30",
    }).startDate,
  );
});

test("rejects missing start dates", () => {
  assert.ok(
    validateItinerary({
      ...valid,
      startDate: "",
    }).startDate,
  );
});
