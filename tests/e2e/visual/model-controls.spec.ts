import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("model switcher and provider settings remain contained at desktop width", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPresetWorkspace(page);
  const modelButton = page.getByRole("button", { name: "切换模型" });
  await expect(modelButton).toBeVisible();
  await modelButton.click();
  const popover = page.locator(".composer-model-popover");
  await expect(popover).toBeVisible();
  const box = await popover.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  await page.locator(".chat-workspace").screenshot({ path: testInfo.outputPath("model-switcher.png"), animations: "disabled" });

  await popover.getByRole("button", { name: /管理供应商与模型/ }).click();
  const panel = page.locator(".settings-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: "刷新状态" })).toBeVisible();
  await expect(panel.getByRole("tablist", { name: "AI 服务配置方式" }).getByRole("tab")).toHaveCount(2);
  await expect(panel.getByRole("region", { name: "管理员 AI 配置" })).toBeVisible();
  await panel.getByRole("tab", { name: /个人 API Key/ }).click();
  await expect(panel.getByRole("button", { name: "读取模型列表" })).toBeVisible();
  await expect(panel.getByRole("tablist", { name: "选择模型供应商" })).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("model-settings.png"), animations: "disabled" });
});
