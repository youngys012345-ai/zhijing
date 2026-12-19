import { expect, test } from "@playwright/test";

test("lightweight demo gate is clear, compact and does not expose test credentials", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "进入知径", exact: true }).first().click();

  const card = page.locator(".auth-card");
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { name: "进入知径体验版" })).toBeVisible();
  await expect(card.getByText("填写邮箱和体验码即可进入，体验数据保存在当前浏览器。")).toBeVisible();
  await expect(card.getByLabel(/你的称呼/)).toBeVisible();
  await expect(card.getByLabel("邮箱")).toBeVisible();
  await expect(card.getByLabel("邮箱")).toHaveValue("");
  await expect(card.getByLabel("体验码")).toBeVisible();
  await expect(card.getByRole("button", { name: /验证并进入/ })).toBeVisible();
  await expect(card.locator(".auth-mode-switch")).toHaveCount(0);
  await expect(card).not.toContainText("test@example.com");
  await expect(card).not.toContainText("12345678");

  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeLessThan(650);
  expect(box!.width).toBeGreaterThanOrEqual(380);
  expect(box!.width).toBeLessThanOrEqual(620);

  await card.screenshot({ path: ".audit/demo-login-card.png" });
});

test("demo gate protects costly APIs and accepts the shared experience code", async ({ page }) => {
  const blocked = await page.request.post("/api/chat", { data: {} });
  expect(blocked.status()).toBe(401);
  expect((await blocked.json()).code).toBe("DEMO_AUTH_REQUIRED");

  await page.goto("/login");
  await page.getByRole("button", { name: "进入知径", exact: true }).first().click();
  await page.getByLabel(/你的称呼/).fill("体验用户");
  await page.getByLabel("邮箱").fill("demo-user@example.com");
  await page.getByLabel("体验码").fill("visual-test-access-code");
  await page.getByRole("button", { name: /验证并进入/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "设置", exact: true })).toBeVisible();

  const session = await page.evaluate(async () => fetch("/api/demo-auth", { cache: "no-store" }).then((response) => response.json() as Promise<{ authenticated: boolean }>));
  expect(session.authenticated).toBe(true);

  await page.evaluate(async () => { await fetch("/api/demo-auth", { method: "DELETE" }); });
  const signedOut = await page.evaluate(async () => fetch("/api/demo-auth", { cache: "no-store" }).then((response) => response.json() as Promise<{ authenticated: boolean }>));
  expect(signedOut.authenticated).toBe(false);
});
