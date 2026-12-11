export const scenarios = [["A private trip immediately leaves its public author page", async ({ page, sandbox, expect }) => {
  const trips = sandbox.connection.model("Itinerary");
  const trip = await trips.create({
    ownerId: sandbox.traveler._id,
    title: "Public Cairo weekend",
    countries: ["EG"],
    startDate: new Date("2030-05-01"),
    visibility: "public",
  });
  try {
    await page.goto(`/authors/${sandbox.traveler.id}`);
    await expect(page.getByText(trip.title, { exact: true })).toBeVisible();
    // A change in another session must take effect without a blog action.
    await trips.updateOne({ _id: trip._id }, { $set: { visibility: "private" } });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Public itineraries (0)" })).toBeVisible();
    await expect(page.getByText(trip.title, { exact: true })).toHaveCount(0);
  } finally {
    await trips.deleteOne({ _id: trip._id });
  }
}]];
