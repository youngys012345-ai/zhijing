import { expect, test } from "@playwright/test";

async function openAuth(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.locator(".showcase-hero-enter").click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test("local account can register, persist, and login", async ({ page }) => {
  const email = "qa-login@zhijing.local";
  const password = "QaTest!2026";
  await openAuth(page);
  await page.getByRole("tab", { name: "注册" }).click();
  await page.getByLabel("你的称呼").fill("测试用户");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "注册并进入" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 3_000 });
  await expect.poll(() => page.evaluate((key) => {
    const account = JSON.parse(localStorage.getItem(key) || "null") as { id?: string } | null;
    return Boolean(account?.id?.startsWith("local-"));
  }, "zhijing-current-user-v1")).toBe(true);

  await openAuth(page);
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("dialog").getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 3_000 });
  await expect(page.locator(".workspace-shell")).toBeVisible();
});

test("preloaded test account can login with the simple credentials", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("zhijing-local-users-v1", JSON.stringify([{ email: "test@example.com", name: "test", passwordHash: "stale-wrong-hash", createdAt: "2025-01-01T00:00:00.000Z" }]));
  });
  await openAuth(page);
  await expect(page.getByLabel("邮箱")).toHaveValue("test@example.com");
  await expect(page.getByLabel("密码")).toHaveValue("12345678");
  await page.getByRole("dialog").getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 3_000 });
  await expect(page.locator(".workspace-shell")).toBeVisible();
  expect(pageErrors.filter((message) => /hydration|server rendered text didn't match/i.test(message))).toEqual([]);
});

test("returning to login restores the documented test credentials", async ({ page }) => {
  await openAuth(page);
  await page.getByRole("tab", { name: "注册" }).click();
  await page.getByLabel("邮箱").fill("someone@example.com");
  await page.getByLabel("密码").fill("another-password");
  await page.getByRole("tab", { name: "登录" }).click();
  await expect(page.getByLabel("邮箱")).toHaveValue("test@example.com");
  await expect(page.getByLabel("密码")).toHaveValue("12345678");
});

test("switching account clears only the active login and opens a healthy login page", async ({ page }) => {
  const accountId = "local-switch-test";
  const workbenchKey = `zhijing-account:${accountId}:knowledge-workbench-data-v1`;
  const sessionCredentialKey = `zhijing-account:${accountId}:knowledge-workbench-provider-credentials-session-v1`;
  await page.goto("/login");
  await page.evaluate(({ id, sessionKey }) => {
    localStorage.setItem("zhijing-current-user-v1", JSON.stringify({ id, email: "switch@example.com", name: "切换测试" }));
    sessionStorage.setItem(sessionKey, JSON.stringify({ deepseek: { apiKey: "session-only" } }));
  }, { id: accountId, sessionKey: sessionCredentialKey });

  await page.goto("/");
  await expect(page.locator(".workspace-shell")).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), workbenchKey)).not.toBeNull();
  const workbenchBeforeSwitch = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.data, workbenchKey);
  await page.getByRole("button", { name: "个人账户详情" }).click();
  await page.getByRole("button", { name: "登录 / 切换账户" }).click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator(".login-showcase-page")).toBeVisible();
  await expect(page.getByText("Internal Server Error", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("zhijing-current-user-v1"))).toBeNull();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.data, workbenchKey)).toEqual(workbenchBeforeSwitch);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), sessionCredentialKey)).toBeNull();
});

test("registration and login show actionable validation errors", async ({ page }) => {
  await openAuth(page);
  await page.getByRole("tab", { name: "注册" }).click();
  await page.getByLabel("你的称呼").fill("测试用户");
  await page.getByLabel("邮箱").fill("invalid@zhijing.local");
  await page.getByLabel("密码").fill("short");
  await page.getByRole("button", { name: "注册并进入" }).click();
  await expect(page.getByRole("status")).toContainText("至少需要 8 位");
});
