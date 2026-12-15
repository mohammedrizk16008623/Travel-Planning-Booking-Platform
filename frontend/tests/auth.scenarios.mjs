import { login } from "./helpers.mjs";
export const scenarios = [
  ["Profile changes password logout and mobile layout", async (tools) => {
    const { page, context, sandbox, expect, assert } = tools;
    const user = await sandbox.createUser("Profile traveller", "profile@ui.example.test");
    await login(tools, user);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel("Full name", { exact: true }).fill("Updated traveller");
    await page.getByLabel("Phone number (optional)").fill("+201234567890");
    await page.getByLabel("Preferred currency").selectOption("EGP");
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("profile has been saved");
    const saved = await sandbox.connection.model("User").findById(user._id);
    assert.equal(saved.name, "Updated traveller");
    assert.equal(saved.preferredCurrency, "EGP");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: "frontend/coverage/browser/account-mobile.png", fullPage: true });
    await page.locator("#change-currentPassword").fill(sandbox.password);
    await page.getByLabel("New password", { exact: true }).fill("ChangedPassword789!");
    await page.getByLabel("Confirm new password", { exact: true }).fill("ChangedPassword789!");
    await page.getByRole("button", { name: "Change password", exact: true }).click();
    await expect(page).toHaveURL(/notice=password/);
    assert.equal((await context.cookies()).some((cookie) => cookie.name === "access_token"), false);
    await login(tools, user, "/account", "ChangedPassword789!");
    await page.getByRole("button", { name: "Log out", exact: true }).click();
    await expect(page).toHaveURL(/notice=logout/);
    assert.equal((await context.request.get("/api/users/me")).status(), 401);
  }],
  ["Deactivation requires confirmation and respects confirmed bookings", async (tools) => {
    const { page, context, sandbox, expect, assert } = tools;
    const user = await sandbox.createUser("Deactivation traveller", "deactivate@ui.example.test");
    await login(tools, user);
    await page.getByRole("button", { name: "Deactivate account", exact: true }).click();
    await page.getByRole("button", { name: "Keep my account", exact: true }).click();
    assert.equal((await sandbox.connection.model("User").findById(user._id)).status, "active");
    await page.getByRole("button", { name: "Deactivate account", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Current password").fill(sandbox.password);
    await page.getByRole("button", { name: "Confirm deactivation", exact: true }).click();
    await expect(page).toHaveURL(/notice=deactivated/);
    assert.equal((await sandbox.connection.model("User").findById(user._id)).status, "deactivated");
    assert.equal((await context.cookies()).some((cookie) => cookie.name === "access_token"), false);
    // The target fixture has an upcoming confirmed booking. Its password may
    // have been replaced by the earlier administrator scenario.
    const blocked = await sandbox.createUser("Booked traveller", "booked@ui.example.test");
    await sandbox.connection.model("HotelBooking").updateOne({ _id: sandbox.booking._id }, { $set: { userId: blocked._id } });
    await login(tools, blocked);
    await page.getByRole("button", { name: "Deactivate account", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Current password").fill(sandbox.password);
    await page.getByRole("button", { name: "Confirm deactivation", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/booking/i);
    assert.equal((await sandbox.connection.model("User").findById(blocked._id)).status, "active");
  }],
  ["Guest protection and login validation", async ({ page, expect }) => {
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?/);
    await expect(page).toHaveURL(/next=%2Faccount/);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page.getByText("Enter a valid email address.", { exact: true })).toBeVisible();
    await expect(page.getByText("Enter your password.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Email address", { exact: true })).toBeFocused();
  }],
  ["Registration verification cookies and return navigation", async (tools) => {
    const { page, context, sandbox, expect, assert } = tools;
    const email = "registered@ui.example.test";
    await page.goto("/register?next=%2Fblog%2Fmine");
    await page.getByLabel("Full name", { exact: true }).fill("New Browser Traveller");
    await page.getByLabel("Email address", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(sandbox.password);
    await page.getByLabel("Confirm password", { exact: true }).fill("Different123!");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByText("Passwords do not match.", { exact: true })).toBeVisible();
    assert.equal(await sandbox.connection.model("User").countDocuments({ email }), 0);
    await page.getByLabel("Confirm password", { exact: true }).fill(sandbox.password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Account created");
    const code = sandbox.mail.code(email, "Verify");
    await page.goto(`/verify-email?token=${code}&next=%2Fblog%2Fmine`);
    // Visiting a link or prefetching must not consume a single-use code.
    assert.equal((await sandbox.connection.model("User").findOne({ email })).emailVerificationPending, true);
    await page.getByRole("button", { name: "Verify email", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Email verified");
    await page.getByRole("link", { name: "Continue to log in", exact: true }).click();
    await page.getByLabel("Email address", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(sandbox.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(/\/blog\/mine$/);
    const cookies = await context.cookies();
    const access = cookies.find((cookie) => cookie.name === "access_token");
    const refresh = cookies.find((cookie) => cookie.name === "refresh_token");
    assert(access?.httpOnly && access.secure && access.sameSite === "Lax");
    assert(refresh?.httpOnly && refresh.secure && refresh.path === "/api/auth");
    assert.equal(await page.evaluate(() => document.cookie.includes("access_token")), false);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
  }],
  ["Lockout and unsafe return URL", async (tools) => {
    const { page, sandbox, expect, url } = tools;
    await page.goto("/login?next=https%3A%2F%2Fexample.com");
    await page.getByLabel("Email address", { exact: true }).fill(sandbox.locked.email);
    await page.getByLabel("Password", { exact: true }).fill(sandbox.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page.getByRole("region", { name: "Welcome back" }).getByRole("alert")).toContainText(/locked/i);
    await page.getByLabel("Email address", { exact: true }).fill(sandbox.traveler.email);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(`${url}/account`);
  }],
  ["Role protection refresh and inactivity expiry", async (tools) => {
    const { page, context, sandbox, expect, assert } = tools;
    await login(tools);
    await page.goto("/account/hotel");
    await expect(page).toHaveURL(/\/account\?denied=1/);
    assert.equal((await context.request.get("/api/admin/accounts")).status(), 403);
    await context.clearCookies({ name: "access_token" });
    await page.goto("/account");
    await expect(page.getByLabel("Full name", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/account$/);
    assert((await context.cookies()).some((cookie) => cookie.name === "access_token"));
    await sandbox.connection.model("User").updateOne({ _id: sandbox.traveler._id }, {
      $set: { lastSessionActivity: new Date(Date.now() - 31 * 60_000) },
    });
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?/);
  }],
  ["Password recovery consumes emailed code once", async (tools) => {
    const { page, sandbox, expect, assert } = tools;
    const user = await sandbox.createUser("Recovery traveller", "recovery@ui.example.test");
    await page.goto("/forgot-password");
    await page.getByLabel("Email address", { exact: true }).fill(user.email);
    await page.getByRole("button", { name: "Send reset email", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("If an active account");
    const code = sandbox.mail.code(user.email, "Reset");
    await page.goto(`/reset-password?token=${code}`);
    await page.getByLabel("New password", { exact: true }).fill("RecoveredPass456!");
    await page.getByLabel("Confirm password", { exact: true }).fill("RecoveredPass456!");
    await page.getByRole("button", { name: "Reset password", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Password reset successfully");
    await login(tools, user, "/account", "RecoveredPass456!");
    const replay = await page.request.post("/api/auth/reset-password", { data: { token: code, newPassword: "AnotherPass789!" } });
    assert.equal(replay.status(), 400);
  }],
];
