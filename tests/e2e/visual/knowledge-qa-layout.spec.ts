import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("knowledge QA uses a compact hierarchy without wrapping or overflow", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 984, height: 1100 });
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "知识库问答" }).click();

  const workspace = page.getByLabel("知识库问答区");
  const header = workspace.locator(".knowledge-qa-header");
  const scope = workspace.locator(".knowledge-qa-scope");
  const composer = workspace.locator(".knowledge-qa-composer .composer-box");
  const suggestions = workspace.locator(".knowledge-qa-suggestions button");

  await expect(workspace.getByRole("heading", { name: "知识库问答" })).toBeVisible();
  await expect(workspace.getByText("仅限当前知识库")).toBeHidden();
  await expect(suggestions).toHaveCount(3);
  expect((await header.boundingBox())?.height).toBeLessThanOrEqual(80);
  expect((await scope.boundingBox())?.height).toBeLessThanOrEqual(60);
  expect((await composer.boundingBox())?.height).toBeLessThanOrEqual(115);
  const horizontalOverflow = await workspace.evaluate((element) => {
    const root = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("*")].filter((child) => {
      if (child instanceof SVGElement) return false;
      const style = getComputedStyle(child);
      if (style.display === "none" || style.position === "fixed") return false;
      const rect = child.getBoundingClientRect();
      return rect.right > root.right + 1 || rect.left < root.left - 1;
    }).map((child) => `${child.tagName.toLowerCase()}.${child.className}`).slice(0, 8);
  });
  expect(horizontalOverflow).toEqual([]);
  expect(await workspace.getByRole("button", { name: "返回对话" }).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await workspace.screenshot({ path: testInfo.outputPath("knowledge-qa-compact.png") });
});

