import { login } from "./helpers.mjs";

export const scenarios = [["Baggage rules show errors beside the affected fields", async (tools) => {
  const { sandbox, page, expect } = tools;
  const moderator = await sandbox.createUser("Baggage moderator", "bags@ui.example.test", { role: "airline_moderator" });
  const airline = await sandbox.connection.model("Airline").create({ name: "Baggage Air", code: "BB", moderatorId: moderator._id });
  await login(tools, moderator, "/account/airline/" + airline.id);
  const price = page.getByLabel("Price per extra bag");
  const count = page.getByLabel("Most extra bags per passenger");
  const save = page.getByRole("button", { name: "Save baggage rules" });
  await save.click();
  await expect(price).toHaveAttribute("aria-invalid", "true");
  await expect(count).toHaveAttribute("aria-invalid", "true");
  await price.fill("150");
  await count.fill("2");
  await page.route("**/api/airlines/*/baggage-policy", (route) => route.fulfill({
    status: 400, json: { message: ["extraBagPrice must be a positive number"] },
  }), { times: 1 });
  await save.click();
  await expect(price).toHaveAccessibleDescription(/positive price/);
  await expect(count).toHaveAttribute("aria-invalid", "false");
  await price.fill("200");
  await save.click();
  await expect(page.getByText("Baggage policy updated.")).toBeVisible();
}]];
