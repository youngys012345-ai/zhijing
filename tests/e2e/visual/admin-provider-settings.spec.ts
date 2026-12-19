import { expect, test } from "@playwright/test";

const administratorCatalog = {
  defaultProviderId: "deepseek",
  defaultModelId: "deepseek-flash",
  providers: [
    { id: "deepseek", name: "DeepSeek", description: "管理员模型", configured: true, catalogReadable: true, status: "ready", statusText: "服务端已配置", models: [{ id: "deepseek-flash", name: "DeepSeek V4.1 Flash", description: "快速回答" }] },
    { id: "bailian", name: "阿里云百炼", description: "管理员模型", configured: true, catalogReadable: true, status: "ready", statusText: "共享测试可用", sharedTest: { enabled: true, available: true, modelId: "qwen3.8-max", stopOnQuota: true, dailyRequestLimit: null, perClientDailyLimit: 100, remainingToday: null }, models: [{ id: "qwen3.8-max", name: "Qwen 3.8 Max", description: "复杂推理" }] },
  ],
};

test("settings logo is transparent and administrator providers are one-click", async ({ page }) => {
  await page.route("**/api/chat/models*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(administratorCatalog),
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();

  const settingsLogo = page.locator(".settings-logo");
  const logoLockup = settingsLogo.locator(".settings-logo-lockup");
  await expect(settingsLogo.locator("img")).toHaveCount(0);
  await expect(logoLockup.locator("svg[data-brand-mark]")).toBeVisible();
  await expect(logoLockup.locator("svg[data-brand-wordmark]")).toBeVisible();
  await expect(settingsLogo).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(settingsLogo).toHaveCSS("box-shadow", "none");

  const administratorServices = page.getByLabel("管理员 AI 配置");
  const modeCards = page.getByRole("tablist", { name: "AI 服务配置方式" });
  const administratorMode = modeCards.getByRole("tab", { name: /管理员配置/ });
  const personalMode = modeCards.getByRole("tab", { name: /个人 API Key/ });
  const deepSeekOption = page.getByLabel("DeepSeek 管理员配置");
  const bailianOption = page.getByLabel("阿里云百炼 管理员配置");
  await expect(administratorMode).toHaveAttribute("aria-selected", "true");
  await expect(personalMode).toHaveAttribute("aria-selected", "false");
  await expect(administratorServices).toBeVisible();
  await expect(deepSeekOption).toContainText("DeepSeek V4.1 Flash");
  await expect(deepSeekOption).toContainText("正在使用");
  await expect(bailianOption).toContainText("Qwen 3.8 Max");
  await expect(page.getByPlaceholder("输入 DeepSeek API Key")).toHaveCount(0);
  await deepSeekOption.screenshot({
    path: test.info().outputPath("deepseek-administrator-provider.png"),
    animations: "disabled",
  });

  const useAdministratorButton = bailianOption.getByRole("button", { name: "使用管理员配置" });
  await expect(useAdministratorButton).toBeEnabled();
  await useAdministratorButton.click();
  await expect(bailianOption).toContainText("正在使用");
  await expect(page.locator(".settings-current-model")).toHaveCount(0);

  const administratorBox = await administratorMode.boundingBox();
  const personalBox = await personalMode.boundingBox();
  expect(administratorBox?.width).toBeCloseTo(personalBox?.width ?? 0, 0);
  await personalMode.click();
  await expect(personalMode).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "个人 API Key" })).toBeVisible();
  await expect(page.getByPlaceholder("输入 DeepSeek API Key")).toBeVisible();

  const panelBox = await page.locator(".settings-panel").boundingBox();
  expect(panelBox).not.toBeNull();
  expect((panelBox?.x ?? 0) + (panelBox?.width ?? 0)).toBeLessThanOrEqual(1440);
  expect((panelBox?.y ?? 0) + (panelBox?.height ?? 0)).toBeLessThanOrEqual(900);
  await page.locator(".settings-panel").screenshot({ path: test.info().outputPath("administrator-provider-settings.png"), animations: "disabled" });
});

test("catalog failure is not reported as a missing administrator configuration", async ({ page }) => {
  await page.route("**/api/chat/models*", (route) => route.abort("failed"));
  await page.goto("/");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();

  await expect(page.getByRole("alert")).toContainText("暂时无法连接知径服务");
  await expect(page.getByRole("alert")).toContainText("这不代表管理员没有配置");
  await expect(page.getByLabel("DeepSeek 管理员配置")).toContainText("状态未知");
  await expect(page.getByText("当前没有可用的管理员配置", { exact: true })).toHaveCount(0);
});

test("a transient outage keeps the last confirmed administrator catalog and recovers online", async ({ page }, testInfo) => {
  let serviceOnline = false;
  await page.route("**/api/chat/models*", (route) => serviceOnline
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(administratorCatalog) })
    : route.abort("failed"));
  await page.addInitScript((catalog) => {
    window.localStorage.setItem("zhijing-provider-catalog-v1", JSON.stringify({ savedAt: Date.now(), providers: catalog.providers }));
  }, administratorCatalog);
  await page.goto("/");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();

  const staleStatus = page.getByRole("status").filter({ hasText: "当前无法连接知径服务" });
  await expect(staleStatus).toContainText("已保留上次确认的管理员配置");
  await expect(page.getByLabel("DeepSeek 管理员配置")).toContainText("等待联网");
  await expect(page.getByLabel("DeepSeek 管理员配置")).toContainText("DeepSeek V4.1 Flash");
  await expect(page.getByText("当前没有可用的管理员配置", { exact: true })).toHaveCount(0);
  await staleStatus.screenshot({ path: testInfo.outputPath("provider-offline-stale-status.png"), animations: "disabled" });

  serviceOnline = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(staleStatus).toHaveCount(0);
  await expect(page.getByLabel("DeepSeek 管理员配置")).toContainText("正在使用");
  await expect(page.locator(".settings-current-model")).toHaveCount(0);
});
