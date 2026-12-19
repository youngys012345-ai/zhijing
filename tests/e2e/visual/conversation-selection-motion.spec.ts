import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("active conversation indicator glides between history cards", async ({ page }) => {
  await openPresetWorkspace(page, { conversations: true });
  const list = page.locator(".conversation-list");
  const indicator = list.locator(".conversation-active-indicator");
  await expect(indicator).toHaveCount(1);
  const initialBox = await indicator.boundingBox();
  expect(initialBox).not.toBeNull();

  await page.evaluate(() => {
    const sample = () => {
      const element = document.querySelector(".conversation-active-indicator");
      const samples = ((window as typeof window & { __conversationMotionSamples?: number[] }).__conversationMotionSamples ??= []);
      if (element) samples.push(element.getBoundingClientRect().y);
      if (samples.length < 36) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await list.locator(".conversation-item").filter({ hasText: "分布式训练原理" }).click();
  await page.waitForTimeout(650);

  const samples = await page.evaluate(() => (window as typeof window & { __conversationMotionSamples?: number[] }).__conversationMotionSamples ?? []);
  const distinctPositions = new Set(samples.map((value) => Math.round(value))).size;
  const finalBox = await indicator.boundingBox();
  expect(finalBox).not.toBeNull();
  expect(Math.abs(finalBox!.y - initialBox!.y)).toBeGreaterThan(20);
  expect(distinctPositions).toBeGreaterThan(3);
  await expect(list.locator(".conversation-item.active")).toContainText("分布式训练原理");
});
