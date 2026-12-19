import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("chat avatars, message content, and type hierarchy stay aligned", async ({ page }, testInfo) => {
  await openPresetWorkspace(page, { conversations: true });
  const chat = page.locator(".chat-workspace");
  const firstAi = chat.locator(".message-row.ai").first();
  await expect(firstAi).toBeVisible();
  await firstAi.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });

  const { avatar, bubble, meta, scroller } = await firstAi.evaluate((element) => {
    const rect = (target: Element | null) => {
      const box = target?.getBoundingClientRect();
      return box && { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    return { avatar: rect(element.querySelector(".assistant-avatar")), bubble: rect(element.querySelector(".message-bubble")), meta: rect(element.querySelector(".message-meta")), scroller: rect(element.closest(".message-scroller")) };
  });
  expect(avatar && bubble && meta && scroller).toBeTruthy();

  expect(avatar!.x - scroller!.x).toBeLessThanOrEqual(36);
  expect(Math.abs(avatar!.y + avatar!.height / 2 - meta!.y - meta!.height / 2)).toBeLessThanOrEqual(4);
  expect(bubble!.x - (avatar!.x + avatar!.width)).toBeLessThanOrEqual(14);

  const fontSize = async (selector: string) => chat.locator(selector).first().evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  expect(await fontSize(".chat-header h2")).toBe(19);
  expect(await fontSize(".message-bubble")).toBe(15);
  expect(await fontSize(".message-meta")).toBe(14);
  expect(await fontSize(".tag-chip")).toBe(13);
  expect(await fontSize(".composer-box textarea")).toBe(15);
  expect(await page.locator(".knowledge-heading").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBe(17);
  expect(await page.locator(".sidebar-title-row > div").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBe(17);

  await chat.screenshot({ path: testInfo.outputPath("chat-layout.png"), animations: "disabled" });
});

test("compact desktop layout and dialog titles use the shared scale", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openPresetWorkspace(page, { conversations: true });
  const shell = await page.locator(".workspace-shell").boundingBox();
  const chat = await page.locator(".chat-workspace").boundingBox();
  expect(shell && chat).toBeTruthy();
  expect(shell!.x + shell!.width).toBeLessThanOrEqual(1024);
  expect(chat!.x + chat!.width).toBeLessThanOrEqual(shell!.x + shell!.width + 1);
  expect(chat!.width).toBeGreaterThanOrEqual(350);
  const modelButton = page.locator(".composer-actions .model-switch-button");
  const sendButton = await page.locator(".composer-actions .send-button").boundingBox();
  expect(await modelButton.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe("nowrap");
  expect(await page.locator(".composer-keyboard-hint").evaluate((element) => getComputedStyle(element).display)).toBe("none");
  expect(sendButton).toBeTruthy();
  const modelButtonBox = await modelButton.boundingBox();
  expect(modelButtonBox).toBeTruthy();
  expect(modelButtonBox!.x + modelButtonBox!.width).toBeLessThanOrEqual(sendButton!.x);
  await page.locator(".workspace-shell").screenshot({ path: testInfo.outputPath("compact-layout.png"), animations: "disabled" });

  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.locator(".settings-content h2")).toBeVisible();
  const settingsTitleSize = await page.locator(".settings-content h2").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.getByRole("button", { name: "归档空间" }).click();
  const archiveTitleSize = await page.locator(".archive-panel h2").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  expect(settingsTitleSize).toBe(22);
  expect(archiveTitleSize).toBe(settingsTitleSize);
});
