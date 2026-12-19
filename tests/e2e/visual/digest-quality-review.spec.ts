import { expect, test } from "@playwright/test";

test.describe("digest quality human review board", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/digest-quality-review.html");
    await page.evaluate(() => localStorage.removeItem("zhijing-digest-r1-human-review-v1"));
    await page.reload();
  });

  test("loads all cases and persists a human decision", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "对话消化质量人工审核" })).toBeVisible();
    await expect(page.locator("#case-list details")).toHaveCount(32);
    await expect(page.locator("#approved")).toHaveText("19");
    await expect(page.locator("#pending")).toHaveText("13");
    await expect(page.locator('details[data-id="h06-explicit-delete-correction"]')).toContainText("GPU 只适合图形渲染");
    await expect(page.locator('details[data-id="b05-document-conversation-chain"]')).toContainText("尚未运行");

    const q16 = page.locator('details[data-id="q16-semantic-hierarchy-without-literal-phrase"]');
    await expect(q16).toHaveAttribute("open", "");
    await expect(q16.getByText("面向 KV Cache 的分页显存管理方法", { exact: false })).toBeVisible();
    await expect(q16.getByRole("button", { name: "需修改" })).toBeDisabled();

    await page.locator("#reviewer").fill("人工审核者");
    await q16.getByRole("button", { name: "需修改" }).click();
    await expect(page.locator("#revise")).toHaveText("1");

    await page.reload();
    await expect(page.locator("#reviewer")).toHaveValue("人工审核者");
    await expect(page.locator("#revise")).toHaveText("1");
  });

  test("filters the current model miss and has no horizontal overflow", async ({ page }) => {
    await page.getByRole("button", { name: "模型漏召回 1" }).click();
    await expect(page.locator("#case-list details:not(.hidden)")).toHaveCount(1);
    await expect(page.locator('details[data-id="q16-semantic-hierarchy-without-literal-phrase"]')).toBeVisible();

    const dimensions = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);

    await page.screenshot({ path: "test-results/digest-quality-review-top.png", fullPage: false });
  });
});
