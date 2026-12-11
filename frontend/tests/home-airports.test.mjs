import assert from "node:assert/strict";
import test from "node:test";
import { AIRPORTS, homeAirports } from "../src/data/airports.ts";

test("homepage choices are limited to official API airports", () => {
  const airports = homeAirports([{
    iata: "LHR",
    name: "Official Heathrow",
    cityId: "london",
    countryCode: "gb",
    timeZone: "Europe/London",
  }]);

  assert.equal(airports.length, 1);
  assert.deepEqual(airports[0], {
    code: "LHR",
    name: "Official Heathrow",
    city: "London",
    country: "GB",
    lat: 51.47,
    lon: -0.45,
  });
});

test("homepage keeps a visual fallback when the airport API is unavailable", () => {
  assert.equal(homeAirports([]), AIRPORTS);
});
