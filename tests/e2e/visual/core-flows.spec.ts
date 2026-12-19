import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { enterCurrentLibrary, openPresetWorkspace } from "../helpers/workspace";

const answerEvents = (reasoning: string, answer: string) => [
  JSON.stringify({ type: "reasoning", text: reasoning }),
  JSON.stringify({ type: "content", text: answer }),
  "",
].join("\n");

test("new chat, prompt suggestions, thought display, answer and reload", async ({ page }) => {
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: answerEvents("先定义概念，再给例子。", "这是**测试回答**。") });
  });
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("button", { name: "解释一个概念" }).click();
  await expect(page.getByRole("textbox", { name: "消息输入框" })).toContainText("用一个具体例子");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "这是测试回答" })).toBeVisible();
  await expect(page.locator(".message-reasoning summary")).toContainText("已完成推理");
  await page.locator(".message-reasoning summary").click();
  await expect(page.locator(".message-reasoning > div")).toContainText("先定义概念");
  await expect(page.locator(".message-row.ai .typing-indicator")).toHaveCount(0);
  await page.waitForTimeout(450);
  await page.reload();
  await enterCurrentLibrary(page);
  await expect(page.locator(".message-row.ai .message-bubble").filter({ hasText: "这是测试回答" })).toBeVisible();
  await expect(page.locator(".message-reasoning summary")).toBeVisible();
});

test("error banner offers retry and retry uses the same question", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/chat", async (route) => {
    attempts += 1;
    if (attempts === 1) await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "模型连接中断", code: "NETWORK_ERROR", retryable: true, requestId: "test-request" }) });
    else await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: "重试成功" }) + "\n" });
  });
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(page.getByRole("button", { name: "切换模型" })).toBeVisible();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("重试测试问题");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.getByRole("alert")).toContainText("服务器连接失败");
  await page.getByRole("alert").getByRole("button", { name: "重试" }).click();
  await expect(page.locator(".message-row.ai .message-bubble")).toContainText("重试成功");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(attempts).toBe(2);
  await expect(page.locator(".message-row.user")).toHaveCount(1);
});

test("knowledge list and navigation controls respond", async ({ page }) => {
  await openPresetWorkspace(page);
  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("button", { name: "收起 推理服务" }).click();
  await expect(tree.locator("#knowledge-node-framework")).toHaveCount(0);
  await tree.getByRole("button", { name: "展开 推理服务" }).click();
  await expect(tree.locator("#knowledge-node-framework")).toBeVisible();
  await tree.getByRole("button", { name: "将 推理服务 标为重点" }).click();
  await expect(tree.getByRole("button", { name: "取消 推理服务 的重点标记" })).toBeVisible();
  const starredRow = tree.locator("#knowledge-node-inference");
  await page.locator(".chat-header").hover();
  await expect(starredRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await starredRow.hover();
  await expect(starredRow).toHaveCSS("background-color", "rgb(244, 247, 255)");
  await page.locator(".chat-header").hover();
  await expect(starredRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await tree.getByRole("button", { name: "重命名 推理服务" }).click();
  await tree.getByRole("textbox", { name: "重命名 推理服务" }).fill("推理服务测试");
  await tree.getByRole("button", { name: "保存重命名" }).click();
  await expect(tree.getByRole("button", { name: "推理服务测试", exact: true })).toBeVisible();
  await tree.getByRole("button", { name: "在 推理服务测试 下新增知识点" }).click();
  await tree.getByRole("textbox", { name: "在 推理服务测试 下新增知识点" }).fill("新增测试节点");
  await tree.getByRole("button", { name: "保存新知识点" }).click();
  await expect(tree.getByRole("button", { name: "新增测试节点", exact: true })).toBeVisible();
  await tree.getByRole("tab", { name: "图谱" }).click();
  await expect(tree.getByRole("button", { name: "进入全屏编辑知识图谱" })).toBeVisible();
  await tree.getByRole("button", { name: "进入全屏编辑知识图谱" }).click();
  await expect(page.getByRole("button", { name: "退出知识图谱全屏" })).toBeVisible();
  await page.getByRole("button", { name: "退出知识图谱全屏" }).click();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "常规设置" })).toBeVisible();
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.getByRole("button", { name: "个人账户详情" }).click();
  await expect(page.getByRole("heading", { name: "个人账户详情" })).toBeVisible();
});

test("compact graph keeps the full map visible and can restore its overview", async ({ page }, testInfo) => {
  await openPresetWorkspace(page);
  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("tab", { name: "图谱" }).click();
  const graph = tree.locator(".knowledge-view-graph");
  const canvas = graph.locator(".flow-canvas");
  const fitButton = graph.getByRole("button", { name: "显示完整知识图谱" });
  await expect(fitButton).toBeVisible();
  await expect(graph.getByText("浏览模式 · 全屏后可编辑")).toBeVisible();
  await fitButton.click();
  await page.waitForTimeout(550);

  const geometry = await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const nodes = [...element.querySelectorAll<HTMLElement>(".react-flow__node-mindmap")].map((node) => {
      const rect = node.getBoundingClientRect();
      return { id: node.getAttribute("data-id"), left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    });
    const outside = nodes.filter((node) => node.left < bounds.left - 2 || node.right > bounds.right + 2 || node.top < bounds.top - 2 || node.bottom > bounds.bottom + 2);
    const zoom = element.querySelector<HTMLElement>(".graph-zoom-control")?.getBoundingClientRect();
    const expand = element.querySelector<HTMLElement>(".graph-expand-button")?.getBoundingClientRect();
    const search = element.querySelector<HTMLElement>(".graph-node-finder.compact")?.getBoundingClientRect();
    const restore = element.querySelector<HTMLElement>(".graph-compact-fit-button")?.getBoundingClientRect();
    return {
      nodeCount: nodes.length,
      outside,
      bottomControlsOverlap: Boolean(zoom && expand && zoom.right > expand.left),
      topControlsOverlap: Boolean(search && restore && search.bottom > restore.top),
    };
  });
  expect(geometry.nodeCount).toBeGreaterThan(8);
  expect(geometry.outside).toEqual([]);
  expect(geometry.bottomControlsOverlap).toBe(false);
  expect(geometry.topControlsOverlap).toBe(false);
  await expect(graph.locator(".react-flow__handle").first()).toHaveCSS("pointer-events", "none");

  const screenshot = testInfo.outputPath("compact-graph-overview.png");
  await graph.screenshot({ path: screenshot, animations: "disabled" });
  await writeFile(testInfo.outputPath("compact-graph-checklist.json"), JSON.stringify({ domChecks: 8, screenshots: [screenshot], result: "pass" }, null, 2));
});

test("parent knowledge tag and theme remain selected after reload", async ({ page }) => {
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("button", { name: "关联 推理服务" }).click();
  await expect(page.locator(".tag-chip").filter({ hasText: "推理服务" })).toBeVisible();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("radio", { name: /澄澈海蓝/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "ocean");
  const themedLogo = page.locator(".theme-logo-preview [data-brand-mark]");
  await expect(themedLogo).toBeVisible();
  expect(await themedLogo.evaluate((element) => getComputedStyle(element).getPropertyValue("--zhijing-left-arc-start").trim())).toBe("#55b8f3");
  expect(await page.locator(".theme-logo-preview [data-brand-wordmark]").evaluate((element) => getComputedStyle(element).getPropertyValue("--zhijing-word-path-end").trim())).toBe("#17417f");
  await page.getByRole("button", { name: "关闭设置" }).click();
  await expect(tree.locator(".knowledge-row.full", { hasText: "推理服务" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.reload();
  await enterCurrentLibrary(page);
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "ocean");
  await expect(page.locator(".tag-chip").filter({ hasText: "推理服务" })).toBeVisible();
});

test("graph search locates a node and its document opens from properties", async ({ page }, testInfo) => {
  await openPresetWorkspace(page);
  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("tab", { name: "图谱" }).click();
  const compactNode = tree.locator(".react-flow__node-mindmap").first();
  await expect(compactNode.locator(".mindmap-node-card")).toHaveCSS("cursor", "default");
  await compactNode.hover();
  await expect(compactNode.locator(".graph-node-hover-action")).toHaveCSS("opacity", "1");
  await expect(compactNode.locator(".graph-node-hover-action svg")).toBeVisible();
  await tree.locator(".knowledge-view-graph").screenshot({ path: testInfo.outputPath("graph-node-hover-action.png"), animations: "disabled" });
  await tree.getByRole("button", { name: "进入全屏编辑知识图谱" }).click();
  const expandedNode = page.locator(".graph-dialog .react-flow__node-mindmap").first();
  await expect(expandedNode.locator(".mindmap-node-card")).toHaveCSS("cursor", "default");
  await expect(expandedNode.locator(".graph-node-hover-action svg")).toBeAttached();
  await page.getByRole("searchbox", { name: "搜索知识图谱节点" }).last().fill("KV Cache 优化");
  const result = page.getByRole("listbox", { name: "知识节点搜索结果" }).getByRole("option", { name: /KV Cache 优化/ });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.locator(".graph-node-editor.open")).toContainText("KV Cache 优化");
  await page.locator(".graph-node-editor.open").getByRole("button", { name: "查看知识点详情" }).click();
  await expect(page.getByRole("heading", { name: "KV Cache 优化", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "关闭知识文档" }).click();
  await expect(page.getByRole("button", { name: "退出知识图谱全屏" })).toBeVisible();
});

test("model switch, conversation rename and pin survive reload", async ({ page }) => {
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("button", { name: "切换模型" }).click();
  await page.locator(".composer-model-popover").getByRole("button", { name: /DeepSeek V4\.1 Flash/ }).click();
  await page.getByRole("button", { name: /未命名学习会话/ }).first().click({ button: "right" });
  await page.getByRole("menu").getByRole("button", { name: "重命名" }).click();
  await page.locator(".conversation-rename-dialog input").fill("会话管理测试");
  await page.locator(".conversation-rename-dialog").getByRole("button", { name: "保存" }).click();
  await page.getByRole("button", { name: /会话管理测试/ }).first().click({ button: "right" });
  await page.getByRole("menu").getByRole("button", { name: "置顶对话" }).click();
  await expect(page.locator(".conversation-group").first()).toContainText("置顶");
  await page.waitForTimeout(400);
  await page.reload();
  await enterCurrentLibrary(page);
  await expect(page.getByRole("button", { name: "切换模型" })).toContainText("DeepSeek V4.1 Flash");
  await expect(page.locator(".conversation-group").first()).toContainText("会话管理测试");
});

test("knowledge deletion can be undone without restoring from backup", async ({ page }) => {
  await openPresetWorkspace(page);
  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("button", { name: "推理服务", exact: true }).hover();
  await tree.getByRole("button", { name: "在 推理服务 下新增知识点" }).click();
  await tree.getByRole("textbox", { name: "在 推理服务 下新增知识点" }).fill("临时删除测试节点");
  await tree.getByRole("button", { name: "保存新知识点" }).click();
  const target = tree.getByRole("button", { name: "临时删除测试节点", exact: true });
  await expect(target).toBeVisible();
  await target.click({ button: "right" });
  await page.getByRole("menu").getByRole("button", { name: "删除节点" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "确认删除" }).click();
  await expect(target).toHaveCount(0);
  await tree.getByRole("button", { name: "撤销上一步" }).click();
  await expect(target).toBeVisible();
});

test("archive and trash are separate, and restore returns chat", async ({ page }) => {
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const conversation = page.getByRole("button", { name: /未命名学习会话/ }).first();
  await conversation.click({ button: "right" });
  await page.getByRole("menu").getByRole("button", { name: "归档对话" }).click();
  await page.getByRole("button", { name: "归档空间" }).click();
  await expect(page.locator(".archive-conversation-card").filter({ hasText: "未命名学习会话" })).toBeVisible();
  await page.locator(".archive-conversation-card").filter({ hasText: "未命名学习会话" }).getByRole("button", { name: "恢复" }).click();
  await page.getByRole("button", { name: "关闭对话管理" }).click();
  await expect(page.getByRole("button", { name: /未命名学习会话/ }).first()).toBeVisible();
  await page.getByRole("button", { name: /未命名学习会话/ }).first().click({ button: "right" });
  await page.getByRole("menu").getByRole("button", { name: "移至回收站" }).click();
  await page.getByRole("button", { name: "回收站" }).click();
  await expect(page.locator(".archive-conversation-card.trashed").filter({ hasText: "未命名学习会话" })).toBeVisible();
  await page.locator(".archive-conversation-card.trashed").filter({ hasText: "未命名学习会话" }).getByRole("button", { name: "恢复" }).click();
  await page.getByRole("button", { name: "关闭对话管理" }).click();
  await expect(page.getByRole("button", { name: /未命名学习会话/ }).first()).toBeVisible();
});

test("stopping a pending answer removes the endless spinner", async ({ page }) => {
  await page.route("**/api/chat", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    try { await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "content", text: "不应在停止后出现" }) + "\n" }); } catch { /* Request was intentionally aborted. */ }
  });
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("停止测试");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible();
  await page.getByRole("button", { name: "停止生成" }).click();
  await expect(page.locator(".message-status")).toContainText("已停止生成");
  await expect(page.locator(".typing-indicator")).toHaveCount(0);
  await page.waitForTimeout(350);
  await page.reload();
  await enterCurrentLibrary(page);
  await expect(page.locator(".message-status")).toContainText("已停止生成");
  await expect(page.locator(".typing-indicator")).toHaveCount(0);
});

test("data backup exports and restores a valid conversation snapshot", async ({ page }) => {
  await openPresetWorkspace(page, { conversations: true });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /导出当前账户全部数据/ }).click(),
  ]);
  const backup = await readFile(await download.path());
  const parsed = JSON.parse(backup.toString("utf8"));
  expect(parsed.format).toBe("zhijing-workbench");
  expect(parsed.version).toBe(4);
  expect(Array.isArray(parsed.mediaAssets)).toBe(true);
  expect(parsed.integrity).toMatchObject({ algorithm: "SHA-256" });
  expect(Array.isArray(parsed.data.conversations)).toBe(true);
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(page.getByRole("button", { name: /未命名学习会话/ })).toBeVisible();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  await page.locator('.data-actions input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backup });
  await expect(page.getByRole("button", { name: /未命名学习会话/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "vLLM 推理优化" })).toBeVisible();
});

test("real DeepSeek response reaches browser without requiring a separate thinking control", async ({ page }) => {
  test.setTimeout(60_000);
  await openPresetWorkspace(page);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(page.getByText("深度思考", { exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "消息输入框" }).fill("只用一句话解释哈希表");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".message-row.ai .message-bubble")).not.toContainText("正在生成回答", { timeout: 45_000 });
  await expect(page.locator(".message-row.ai .typing-indicator")).toHaveCount(0, { timeout: 45_000 });
  await expect(page.locator(".message-row.ai .message-bubble")).not.toBeEmpty();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
