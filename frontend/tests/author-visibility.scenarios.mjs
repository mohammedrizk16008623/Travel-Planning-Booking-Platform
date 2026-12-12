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
}], ["A guest post drops a private trip even without a cache refresh", async ({ page, sandbox, expect }) => {
  const trips = sandbox.connection.model("Itinerary");
  const trip = await trips.create({
    ownerId: sandbox.traveler._id, title: "Attached Cairo weekend", countries: ["EG"],
    startDate: new Date("2030-05-01"), visibility: "public",
  });
  const posts = sandbox.connection.model("Post");
  const post = await posts.create({
    authorId: sandbox.traveler._id, title: "Trip visibility test", body: "A weekend away.",
    status: "published", publishedAt: new Date(), itineraryId: trip._id,
  });
  try {
    await page.goto(`/blog/${post.id}`);
    await expect(page.getByText(trip.title, { exact: true })).toBeVisible();
    await trips.updateOne({ _id: trip._id }, { $set: { visibility: "private" } });
    await page.reload();
    await expect(page.getByRole("heading", { name: post.title })).toBeVisible();
    await expect(page.getByText(trip.title, { exact: true })).toHaveCount(0);
  } finally {
    await posts.deleteOne({ _id: post._id });
    await trips.deleteOne({ _id: trip._id });
  }
}]];
