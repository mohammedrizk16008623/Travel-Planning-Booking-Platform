import { login } from "./helpers.mjs";
export const scenarios = [
  ["Moderator creation and role home", async (tools) => {
    const { page, sandbox, expect, assert } = tools;
    await login(tools, sandbox.admin, "/admin/moderators");
    await page.getByLabel("Full name", { exact: true }).fill("Hotel moderator");
    await page.getByLabel("Email", { exact: true }).fill("moderator@ui.example.test");
    await page.getByLabel("Hotel ID", { exact: true }).fill(sandbox.hotel.id);
    await page.getByLabel("Temporary password", { exact: true }).fill("Temporary123!");
    await page.getByRole("button", { name: "Create moderator", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Moderator created");
    const moderator = await sandbox.connection.model("User").findOne({ email: "moderator@ui.example.test" });
    assert.equal(moderator.role, "hotel_moderator");
    assert.equal((await sandbox.connection.model("Hotel").findById(sandbox.hotel._id)).moderatorId.toString(), moderator.id);
    await page.goto("/change-temporary-password?email=moderator%40ui.example.test");
    await page.getByLabel("Temporary password", { exact: true }).fill("Temporary123!");
    await page.getByLabel("New password", { exact: true }).fill("ModeratorPass123!");
    await page.getByLabel("Confirm password", { exact: true }).fill("ModeratorPass123!");
    await page.getByRole("button", { name: "Set password and log in", exact: true }).click();
    await expect(page).toHaveURL(/\/account\/hotel$/);
    await expect(page.getByRole("heading", { name: "Hotel moderator dashboard" })).toBeVisible();
  }],
  ["Provider changes preserve bookings and account pagination", async (tools) => {
    const { page, sandbox, expect, assert } = tools;
    await login(tools, sandbox.admin, "/admin/accounts");
    await page.getByRole("link", { name: "Next", exact: true }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.goto(`/admin/providers?type=hotel&id=${sandbox.hotel.id}`);
    await page.getByRole("button", { name: "Review change", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("deactivated");
    assert.equal((await sandbox.connection.model("Hotel").findById(sandbox.hotel._id)).isActive, false);
    assert.equal((await sandbox.connection.model("HotelBooking").findById(sandbox.booking._id)).status, "Confirmed");
    await page.getByLabel("Action", { exact: true }).selectOption("reactivate");
    await page.getByRole("button", { name: "Review change", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reactivate", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("reactivated");
    await page.goto("/admin/bookings?type=hotel&status=Confirmed");
    await expect(page.getByText("UI-SANDBOX-BOOKING", { exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: "Inspect booking" }).click();
    await expect(page.getByRole("link", { name: "Manage provider availability" })).toBeVisible();
  }],
  ["Admin accounts suspension reactivation and temporary password", async (tools) => {
    const { page, sandbox, expect, assert } = tools;
    await login(tools, sandbox.admin, "/admin/accounts");
    await page.goto(`/admin/accounts?search=${encodeURIComponent(sandbox.target.email)}`);
    const suspend = page.getByRole("button", { name: `Suspend ${sandbox.target.email}`, exact: true });
    await suspend.click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal((await sandbox.connection.model("User").findById(sandbox.target._id)).status, "active");
    await suspend.click();
    await page.getByRole("dialog").getByRole("button", { name: "Suspend account", exact: true }).click();
    await expect(page.getByRole("button", { name: `Reactivate ${sandbox.target.email}`, exact: true })).toBeVisible();
    assert.equal((await sandbox.connection.model("User").findById(sandbox.target._id)).status, "suspended");
    await page.getByRole("button", { name: `Reactivate ${sandbox.target.email}`, exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reactivate account", exact: true }).click();
    await expect(suspend).toBeVisible();
    await page.getByRole("button", { name: `Reset password for ${sandbox.target.email}`, exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reset password", exact: true }).click();
    const temporary = page.getByLabel("Temporary password", { exact: true });
    await expect(temporary).toBeVisible();
    const password = await temporary.inputValue();
    assert(password.length >= 8);
    await page.goto("/login");
    await page.getByLabel("Email address", { exact: true }).fill(sandbox.target.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.getByRole("link", { name: "Choose your own password", exact: true }).click();
    await page.getByLabel("Temporary password", { exact: true }).fill(password);
    await page.getByLabel("New password", { exact: true }).fill("MyOwnPassword123!");
    await page.getByLabel("Confirm password", { exact: true }).fill("MyOwnPassword123!");
    await page.getByRole("button", { name: "Set password and log in", exact: true }).click();
    await expect(page).toHaveURL(/\/account$/);
    assert.equal((await sandbox.connection.model("User").findById(sandbox.target._id)).mustChangePassword, false);
  }],
];
