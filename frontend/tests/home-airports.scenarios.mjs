export const scenarios = [["Homepage flight planner uses backend airports", async ({ page, sandbox, expect }) => {
  await sandbox.connection.model("ItineraryRefAirport").updateOne(
    { iata_code: "DXB" },
    { $setOnInsert: {
      iata_code: "DXB",
      name: "Dubai International Airport",
      city_id: "dubai",
      country_code: "AE",
      time_zone: "Asia/Dubai",
    } },
    { upsert: true },
  );

  await page.goto("/");
  const choices = async () => page.evaluate(() => {
    const input = document.querySelector('form[aria-label="Search flights"] input[list]');
    if (!(input instanceof HTMLInputElement)) return [];
    const listId = input.getAttribute("list");
    const list = listId ? document.getElementById(listId) : null;
    return list ? [...list.querySelectorAll("option")].map((option) => option.value) : [];
  });

  await expect.poll(choices).toContain("Dubai (DXB)");
  expect(await choices()).not.toContain("New York (JFK)");
}]];
