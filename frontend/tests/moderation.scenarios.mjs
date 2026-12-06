import { login } from "./helpers.mjs";
export const scenarios = [
  ["Analytics and audit filters reflect real fixture data", async (tools) => {
    const { page, sandbox, expect, assert } = tools;
    await login(tools, sandbox.admin, "/admin/analytics");
    await expect(page.getByText("Sandbox Nile Hotel", { exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "EGP 2,400.00", exact: true }).first()).toBeVisible();
    await page.getByLabel("From (UTC)").fill("2026-12-10");
    await page.getByLabel("Through (UTC)").fill("2026-12-01");
    await page.getByRole("button", { name: "Apply filters", exact: true }).click();
    await expect(page.locator("#analytics-error")).toContainText("start date");
    await page.goto("/admin/audit-logs?action=MODERATOR_CREATED");
    await expect(page.getByRole("heading", { name: "Moderator created", exact: true }).first()).toBeVisible();
    await page.goto("/admin/accounts?search=no-such-account");
    await expect(page.getByText("No accounts match these filters.", { exact: true })).toBeVisible();
    assert.equal((await page.request.get("/api/admin/analytics/providers")).status(), 200);
  }],
  ["Report inspection and confirmed moderation persist", async (tools) => {
    const { page, sandbox, expect, assert } = tools;
    await login(tools, sandbox.admin, "/admin/reports");
    await expect(page.getByText("Sandbox report for checking moderation", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Inspect post", exact: true }).click();
    await expect(page.getByText("Reported sandbox post", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Hide content", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal((await sandbox.connection.model("Post").findById(sandbox.post._id)).isHidden, false);
    await page.getByRole("button", { name: "Hide content", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Hide content", exact: true }).click();
    await expect(page).toHaveURL(/status=hidden/);
    assert.equal((await sandbox.connection.model("Post").findById(sandbox.post._id)).isHidden, true);
    assert.equal((await sandbox.connection.model("ContentReport").findById(sandbox.report._id)).status, "hidden");
    await page.goto(`/admin/content/post/${sandbox.post.id}`);
    await page.getByRole("button", { name: "Delete content", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete permanently", exact: true }).click();
    await expect(page).toHaveURL(/status=deleted/);
    assert.equal(await sandbox.connection.model("Post").findById(sandbox.post._id), null);
  }],
];
