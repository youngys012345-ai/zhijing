import { expect, test } from "@playwright/test";

test("public deployment is healthy, gated, and visually usable", async ({ page }, testInfo) => {
  const accessCode = process.env.ZHIJING_PUBLIC_ACCESS_CODE;
  expect(accessCode, "ZHIJING_PUBLIC_ACCESS_CODE must be provided by the deployment operator").toBeTruthy();

  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: "ok", administratorProviders: ["bailian"] });

  const blocked = await page.request.post("/api/chat", { data: {} });
  expect(blocked.status()).toBe(401);

  await page.goto("/login");
  await page.getByRole("button", { name: "进入知径", exact: true }).first().click();
  const card = page.locator(".auth-card");
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { name: "进入知径体验版" })).toBeVisible();
  const cardBox = await card.boundingBox();
  expect(cardBox).not.toBeNull();
  expect(cardBox!.width).toBeGreaterThanOrEqual(380);
  expect(cardBox!.width).toBeLessThanOrEqual(620);
  expect(cardBox!.height).toBeLessThan(650);
  await card.screenshot({ path: testInfo.outputPath("public-login-card.png"), animations: "disabled" });

  await card.getByLabel(/你的称呼/).fill("赛事评审");
  await card.getByLabel("邮箱").fill("judge@example.com");
  await card.getByLabel("体验码").fill(accessCode!);
  await card.getByRole("button", { name: /验证并进入/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "设置", exact: true })).toBeVisible({ timeout: 20_000 });

  const viewport = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
  }));
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.innerWidth + 1);
  expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.innerHeight + 1);
  await page.screenshot({ path: testInfo.outputPath("public-workbench.png"), animations: "disabled" });
});
