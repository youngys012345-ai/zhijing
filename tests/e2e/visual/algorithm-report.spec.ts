import { expect, test } from "@playwright/test";

test("algorithm report presents the research and current pipeline as an interactive visual document", async ({ page }, testInfo) => {
  await page.goto("/knowledge-graph-algorithm-report.html");

  await expect(page.getByRole("heading", { level: 1 })).toContainText("图谱约束的增量融合");
  await expect(page.locator("details.project")).toHaveCount(8);
  await expect(page.locator("figure svg")).toHaveCount(1);
  await expect(page.locator("table")).toHaveCount(3);

  await page.getByRole("button", { name: "全部展开" }).click();
  await expect.poll(() => page.locator("details.project[open]").count()).toBe(8);
  await page.getByRole("button", { name: "关系与融合" }).click();
  await expect(page.getByText("父级重排分数", { exact: true })).toBeVisible();
  await expect(page.getByText("轻量操作本体", { exact: true })).toBeVisible();
  await expect(page.getByText("独立证据累计", { exact: true })).toBeVisible();
  await expect(page.locator("#tab-fusion")).toContainText("supportₖ₊₁");
  await expect(page.locator("#current")).toContainText("本体约束、实体锚定、证据累计");
  await expect(page.locator("#tab-fusion")).toContainText("parentScore = confidence");

  const sidebarPosition = await page.locator(".sidebar").evaluate((element) => getComputedStyle(element).position);
  expect(sidebarPosition).toBe("sticky");
  await page.screenshot({ path: testInfo.outputPath("algorithm-report-desktop.png"), fullPage: false });

  await page.setViewportSize({ width: 780, height: 900 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await expect(page.locator(".sidebar")).toBeVisible();
});
