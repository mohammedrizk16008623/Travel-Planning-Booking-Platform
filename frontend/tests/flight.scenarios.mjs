import { login } from "./helpers.mjs";

export const scenarios = [["Flight search details round-trip handoff and mobile layout", async (tools) => {
  const { page, sandbox, expect, assert } = tools;
  await sandbox.connection.model("ItineraryRefAirport").create([
    { iata_code: "CAI", name: "Cairo International Airport", city_id: "cairo", country_code: "EG", time_zone: "Africa/Cairo" },
    { iata_code: "LHR", name: "London Heathrow Airport", city_id: "london", country_code: "GB", time_zone: "Europe/London" },
  ]);
  await sandbox.connection.model("Airline").updateOne({ _id: sandbox.airline._id }, { $set: {
    isActive: true,
    cancellationPolicy: { tiers: [{ daysBeforeDeparture: 7, refundPercentage: 75 }] },
  }});
  const departure = new Date(Date.now() + 30 * 86_400_000);
  departure.setUTCHours(10, 0, 0, 0);
  const arrival = new Date(departure.getTime() + 5 * 60 * 60_000);
  const departureLocalDate = departure.toISOString().slice(0, 10);
  const returnDeparture = new Date(departure.getTime() + 7 * 86_400_000);
  const returnArrival = new Date(returnDeparture.getTime() + 5 * 60 * 60_000);
  const returnLocalDate = returnDeparture.toISOString().slice(0, 10);
  const [outbound, returning] = await sandbox.connection.model("Flight").create([{
    airlineId: sandbox.airline._id,
    flightNumber: "ZZ101",
    departureAirport: "CAI",
    arrivalAirport: "LHR",
    departureTimeUtc: departure,
    arrivalTimeUtc: arrival,
    departureLocalDate,
    status: "Scheduled",
    cabins: [{ cabinClass: "Economy", totalSeats: 20, price: 3500, freeBaggageAllowance: 1, maxWeightPerBagKg: 23, bookedSeats: 0, heldSeats: 0 }],
  }, {
    airlineId: sandbox.airline._id,
    flightNumber: "ZZ102",
    departureAirport: "LHR",
    arrivalAirport: "CAI",
    departureTimeUtc: returnDeparture,
    arrivalTimeUtc: returnArrival,
    departureLocalDate: returnLocalDate,
    status: "Scheduled",
    cabins: [{ cabinClass: "Economy", totalSeats: 20, price: 3200, freeBaggageAllowance: 1, maxWeightPerBagKg: 23, bookedSeats: 0, heldSeats: 0 }],
  }]);

  await page.goto(`/flights?from=CAI&to=LHR&depart=${departureLocalDate}&adults=1`);
  await expect(page.getByText("ZZ101")).toBeVisible();
  await expect(page.getByRole("link", { name: /Economy/ })).toBeVisible();
  await page.getByRole("link", { name: /Economy/ }).click();
  await expect(page).toHaveURL(/\/flights\/[a-f0-9]{24}/);
  await expect(page.getByRole("heading", { name: "CAI" })).toBeVisible();
  await expect(page.getByText("London Heathrow Airport", { exact: true })).toBeVisible();
  await expect(page.getByText("75% back")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: "frontend/coverage/browser/flights-mobile.png", fullPage: true });

  await page.setViewportSize({ width: 1280, height: 900 });
  await login(tools, sandbox.traveler, "/flights");
  await page.goto(`/flights?from=CAI&to=LHR&depart=${departureLocalDate}&return=${returnLocalDate}&adults=1`);
  await expect(page.getByRole("heading", { name: "Outbound flights" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Choose your outbound fare first" })).toBeVisible();
  await page.getByRole("link", { name: /Economy.*choose outbound/ }).click();
  await expect(page).toHaveURL(new RegExp(`outboundFlight=${outbound.id.toString()}`));
  await expect(page.getByText("Outbound selected in Economy.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Return flights" })).toBeVisible();
  await page.getByRole("link", { name: /Economy.*choose return and book/ }).click();
  await expect(page).toHaveURL(/\/flight-bookings\/new\?/);
  const bookingUrl = new URL(page.url());
  assert.equal(bookingUrl.searchParams.get("flight"), outbound.id.toString());
  assert.equal(bookingUrl.searchParams.get("return"), returning.id.toString());
  assert.equal(bookingUrl.searchParams.get("cabin"), "Economy");
  assert.equal(bookingUrl.searchParams.get("returnCabin"), "Economy");
}]];
