import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { openPresetWorkspace } from "../helpers/workspace";

test("new-conversation suggestions fit without overlap", async ({ page }, testInfo) => {
  const measurements = [];
  for (const width of [1440, 1100, 900, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await openPresetWorkspace(page);
    await page.getByRole("button", { name: "新建", exact: true }).click();
    const suggestions = page.locator(".prompt-suggestions");
    await expect(suggestions).toBeVisible();
    await page.waitForTimeout(220);
    const buttons = suggestions.locator("button");
    await expect(buttons).toHaveCount(3);
    const boxes = await Promise.all([0, 1, 2].map((index) => buttons.nth(index).boundingBox()));
    const container = await suggestions.boundingBox();
    measurements.push({ width, container, boxes, writingModes: await Promise.all([0, 1, 2].map((index) => buttons.nth(index).evaluate((element) => getComputedStyle(element).writingMode))) });
    expect(boxes.every(Boolean)).toBe(true);
    expect(boxes.every((box) => box && box.width >= 90)).toBe(true);
    expect(boxes.every((box) => box && container && box.x >= container.x - 1 && box.x + box.width <= container.x + container.width + 1)).toBe(true);
    const lineOverlaps = boxes.some((left, index) => boxes.slice(index + 1).some((right) => left && right && left.x < right.x + right.width - 1 && right.x < left.x + left.width - 1 && left.y < right.y + right.height - 1 && right.y < left.y + left.height - 1));
    expect(lineOverlaps).toBe(false);
  }
  await mkdir(testInfo.outputDir, { recursive: true });
  const imagePath = testInfo.outputPath("new-conversation-prompts.png");
  await page.locator(".chat-welcome").screenshot({ path: imagePath, animations: "disabled" });
  const manifestPath = testInfo.outputPath("visual-check.json");
  await writeFile(manifestPath, JSON.stringify({ images: [imagePath], criteria: ["三个引导按钮保持正常横排或完整纵排，字从左到右显示，没有重叠"], measurements }, null, 2));
  console.log(`VISUAL_CHECK_MANIFEST=${manifestPath}`);
});

test("fast answer reaches the browser and replaces typing indicator", async ({ page }) => {
  test.setTimeout(60_000);
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("requestfailed", (request) => browserErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(page.getByRole("button", { name: "切换模型" })).toBeVisible();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("只回答四个字：测试成功");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble")).toContainText("测试成功", { timeout: 45_000 });
  await expect(page.locator(".message-row.ai .typing-indicator")).toHaveCount(0);
  expect(browserErrors).toEqual([]);
});
