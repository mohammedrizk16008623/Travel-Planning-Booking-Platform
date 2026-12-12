import { login } from "./helpers.mjs";

export const scenarios = [
  ["Creating an airline leaves the form ready for the next one", async (tools) => {
    const { page, sandbox, expect } = tools;
    await login(tools, sandbox.admin, "/admin/airlines/new");
    const save = page.getByRole("button", { name: "Create airline" });
    await page.getByLabel("Airline name").fill("Sample Airlines");
    await page.getByLabel("IATA code").fill("SS");
    await save.click();
    await expect(page.getByText(/Sample Airlines was created/)).toBeVisible();
    await expect(save).toBeEnabled();
    await page.getByLabel("Airline name").fill("Second Airlines");
    await page.getByLabel("IATA code").fill("SS");
    await save.click();
    await expect(page.getByLabel("IATA code")).toHaveAccessibleDescription(/already exists/);
  }],
  ["Room and date errors identify their fields", async (tools) => {
    const { page, sandbox, expect } = tools;
    const moderator = await sandbox.createUser("Rooms moderator", "rooms@ui.example.test", { role: "hotel_moderator" });
    await sandbox.connection.model("Hotel").updateOne({ _id: sandbox.hotel._id }, { $set: { moderatorId: moderator._id } });
    await login(tools, moderator, "/account/hotel/rooms");
    const room = page.getByLabel("Room number or name");
    const save = page.getByRole("button", { name: "Add room", exact: true });
    await room.fill("   ");
    await page.getByLabel("Price per night").fill("500");
    await save.click();
    await expect(room).toHaveAccessibleDescription(/room number/);
    await room.fill("101");
    await save.click();
    await page.getByText("Manage dates", { exact: true }).first().click();
    const end = page.getByLabel("To (last check-out)").first();
    await end.fill("2000-01-01");
    await page.getByRole("button", { name: "Open new dates" }).click();
    await expect(end).toHaveAccessibleDescription(/after the start date/);
  }],
];
