import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("first assistant response creates the topic title and long titles remain readable", async ({ page }) => {
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: `${JSON.stringify({ type: "content", text: "## PagedAttention 与 KV Cache 的显存优化机制\n\n分页管理可以减少显存碎片。" })}\n`,
    });
  });

  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("请详细解释 PagedAttention 如何优化 KV Cache，并给出学习路径");
  await page.getByRole("button", { name: "发送消息" }).click();

  const headerTitle = page.locator(".chat-header h2");
  const historyTitle = page.locator(".conversation-item.active .conversation-copy strong > span");
  await expect(headerTitle).toHaveText("PagedAttention 与 KV Cache 的显存优化机制");
  await expect(historyTitle).toHaveText("PagedAttention 与 KV Cache 的显存优化机制");
  await expect(headerTitle).not.toContainText("请详细解释");

  await page.getByRole("button", { name: "对话更多操作" }).click();
  await page.getByRole("button", { name: "重命名", exact: true }).click();
  const longTitle = "PagedAttention、KV Cache 与连续批处理的显存管理和推理性能优化学习路径";
  await page.locator(".conversation-rename-dialog input").fill(longTitle);
  await page.locator(".conversation-rename-dialog").getByRole("button", { name: "保存" }).click();
  await expect(headerTitle).toHaveText(longTitle);
  await expect(historyTitle).toHaveText(longTitle);
  await expect(headerTitle).toHaveAttribute("title", longTitle);
  await expect(historyTitle).toHaveAttribute("title", longTitle);

  const layout = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>(".chat-header h2");
    const history = document.querySelector<HTMLElement>(".conversation-item.active .conversation-copy strong > span");
    if (!header || !history) throw new Error("conversation title elements missing");
    const headerStyle = getComputedStyle(header);
    const historyStyle = getComputedStyle(history);
    return {
      header: { lineClamp: headerStyle.getPropertyValue("-webkit-line-clamp"), whiteSpace: headerStyle.whiteSpace, height: header.getBoundingClientRect().height },
      history: { lineClamp: historyStyle.getPropertyValue("-webkit-line-clamp"), whiteSpace: historyStyle.whiteSpace, height: history.getBoundingClientRect().height },
    };
  });
  expect(layout.header.lineClamp).toBe("2");
  expect(layout.header.whiteSpace).toBe("normal");
  expect(layout.history.lineClamp).toBe("2");
  expect(layout.history.whiteSpace).toBe("normal");
  expect(layout.header.height).toBeGreaterThan(20);
  expect(layout.history.height).toBeGreaterThan(20);
});
