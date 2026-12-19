import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("the active page serves its referenced stylesheet and keeps the workbench grid", async ({ page, request }) => {
  await openPresetWorkspace(page);

  const stylesheetHref = await page.locator('link[rel="stylesheet"]').first().getAttribute("href");
  expect(stylesheetHref).toMatch(/^\/_next\/static\/css\/.+\.css$/);

  const stylesheet = await request.get(stylesheetHref!);
  expect(stylesheet.status()).toBe(200);
  expect(stylesheet.headers()["content-type"]).toContain("text/css");
  expect(await stylesheet.text()).toContain(".workspace-shell");

  const shell = page.locator(".workspace-shell");
  await expect(shell).toBeVisible();
  expect(await shell.evaluate((element) => getComputedStyle(element).display)).toBe("grid");

  const rail = await page.locator(".global-rail").boundingBox();
  const history = await page.locator(".conversation-sidebar").boundingBox();
  expect(rail).not.toBeNull();
  expect(history).not.toBeNull();
  expect(rail!.width).toBeGreaterThan(50);
  expect(history!.x).toBeGreaterThan(rail!.x + rail!.width);
});
