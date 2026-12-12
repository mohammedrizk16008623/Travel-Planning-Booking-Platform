import { login } from "./helpers.mjs";

export const scenarios = [["Flight changes page by airline, show current terms and verify failed returns", async (tools) => {
  const db = tools.sandbox.connection;
  const airports = await db.model("ItineraryRefAirport").create([
    { iata_code: "CDG", name: "Charles de Gaulle", city_id: "paris", country_code: "FR", time_zone: "Europe/Paris" },
    { iata_code: "JFK", name: "John F. Kennedy", city_id: "new_york", country_code: "US", time_zone: "America/New_York" },
  ]);
  try {
    await checkChange(tools);
  } finally {
    // Later scenarios check that airports absent from the database stay hidden.
    await db.model("ItineraryRefAirport").deleteMany({ _id: { $in: airports.map((a) => a._id) } });
  }
}]];

async function checkChange(tools) {
  const { page, sandbox, expect, assert } = tools;
  const db = sandbox.connection;
  const airline = await db.model("Airline").create({
    code: "TT", name: "Change Air", baggagePolicy: { extraBagPrice: 100, maxExtraBagsPerPassenger: 2 },
  });
  const day = new Date(Date.now() + 60 * 86400000);
  day.setUTCHours(7, 0, 0, 0);
  const flight = (i) => ({
    airlineId: i < 10 ? sandbox.airline._id : airline._id,
    flightNumber: (i < 10 ? "ZZ" : "TT") + (300 + i),
    departureAirport: "CDG", arrivalAirport: "JFK", departureLocalDate: day.toISOString().slice(0, 10),
    departureTimeUtc: new Date(day.getTime() + i * 60000),
    arrivalTimeUtc: new Date(day.getTime() + (480 + i) * 60000), status: "Scheduled",
    cabins: [{ cabinClass: "Economy", totalSeats: 20, price: i === 10 ? 1000 : 950,
      freeBaggageAllowance: 1, maxWeightPerBagKg: 23, bookedSeats: 0, heldSeats: 0 }],
  });
  const flights = await db.model("Flight").create(Array.from({ length: 21 }, (_, i) => flight(i)));
  await login(tools);
  const hold = await page.request.post("/api/flight-bookings/hold", { data: {
    segments: [{ flightId: flights[10].id, cabinClass: "Economy" }],
    passengers: { adults: 1, children: 0, infants: 0 },
  } });
  assert.equal(hold.status(), 201, await hold.text());
  const { id } = await hold.json();
  const details = await page.request.post("/api/flight-bookings", { data: {
    bookingId: id, acceptPolicies: true,
    passengers: [{ type: "adult", firstName: "Mona", lastName: "Hassan", dateOfBirth: "1995-03-14",
      nationality: "EG", passportNumber: "A1234567", passportExpiry: "2035-01-01", extraBags: 1, extraBagsWeightKg: 17 }],
  } });
  assert.equal(details.status(), 201, await details.text());
  // Represent an earlier purchase in the disposable database. No card service is used.
  await db.model("FlightBooking").updateOne({ _id: id }, { $set: {
    status: "Confirmed", confirmedAt: new Date(), bookingReference: "ABCDEF",
  } });
  await db.model("Airline").updateOne({ _id: airline._id }, { $set: {
    "baggagePolicy.extraBagPrice": 200,
    cancellationPolicy: { tiers: [{ daysBeforeDeparture: 3, refundPercentage: 70 }] },
  } });

  const path = `/flight-bookings/${id}/change`;
  await page.goto(path);
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await page.getByRole("navigation", { name: "Replacement flights" }).getByText("Next").click();
  await expect(page.getByText("TT320", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Move here" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(/50\.00 to pay/);
  await expect(dialog).toContainText(/23 kg/);
  await expect(dialog).toContainText(/200\.00 each/);
  await expect(dialog).toContainText("70%");
  await dialog.getByText("Hold and pay").click();
  await expect(dialog.getByText(/Tick the box/)).toBeVisible();
  await dialog.getByRole("checkbox").check();
  await dialog.getByText("Hold and pay").click();
  await expect(page).toHaveURL(new RegExp(path + "/pay$"));
  await expect(page.getByText("70%", { exact: true })).toBeVisible();

  // A stale failure redirect must still read the payment before displaying a result.
  const paymentId = "507f1f77bcf86cd799439012";
  await page.route("**/api/payments/" + paymentId, (route) => route.fulfill({ json: {
    paymentId, bookingId: id, bookingType: "flight_change", status: "succeeded", bookingConfirmationStatus: "confirmed",
  } }));
  await page.goto(path + "/pay?paid=1&payment_id=" + paymentId + "&redirect_status=failed");
  await expect(page).toHaveURL(new RegExp("/flight-bookings/" + id + "#changes$"));
  await expect(page.getByText(/Nothing was charged/)).toHaveCount(0);
}
