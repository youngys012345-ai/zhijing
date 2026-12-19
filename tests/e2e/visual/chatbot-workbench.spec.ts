import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { openPresetWorkspace } from "../helpers/workspace";

test("chat preserves long answers and renders CommonMark plus GFM structures", async ({ page }) => {
  const longTail = `长回答正文${"保持完整".repeat(900)}末尾完整标记`;
  const markdown = [
    "# 一级标题",
    "#### 四级标题",
    "**粗体**、*斜体*、~~删除线~~与 `inline code`",
    "- 无序列表",
    "  - 嵌套项目",
    "1. 有序列表",
    "- [x] 已完成任务",
    "> 引用内容",
    "```ts\nconst answer = 42;\n```",
    "| 技术 | 作用 |\n| --- | --- |\n| PagedAttention | KV Cache 管理 |",
    "[安全链接](https://example.com)",
    "---",
    longTail,
  ].join("\n\n");
  await page.route("**/api/chat", (route) => route.fulfill({
    status: 200,
    contentType: "application/x-ndjson",
    body: `${JSON.stringify({ type: "content", text: markdown })}\n`,
  }));
  await openPresetWorkspace(page, { conversations: true });
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("textbox", { name: "消息输入框" }).fill("请返回 Markdown 格式测试内容");
  await page.getByRole("button", { name: "发送消息" }).click();

  const bubble = page.locator(".message-row.ai .message-bubble").last();
  await expect(bubble.getByRole("heading", { name: "一级标题", level: 1 })).toBeVisible();
  await expect(bubble.getByRole("heading", { name: "四级标题", level: 4 })).toBeVisible();
  await expect(bubble.locator("ul")).toHaveCount(3);
  await expect(bubble.locator("ol")).toHaveCount(1);
  await expect(bubble.locator("input[type='checkbox']:checked")).toHaveCount(1);
  await expect(bubble.locator("blockquote")).toContainText("引用内容");
  await expect(bubble.locator("pre code")).toContainText("const answer = 42;");
  await expect(bubble.locator("table")).toContainText("PagedAttention");
  await expect(bubble.locator("a[href='https://example.com']")).toContainText("安全链接");
  await expect(bubble.locator("hr")).toHaveCount(1);
  await expect(bubble.locator("del")).toContainText("删除线");
  await expect(bubble).toContainText("末尾完整标记");
  expect(await bubble.evaluate((element) => ({
    textLength: element.textContent?.length ?? 0,
    overflow: getComputedStyle(element).overflow,
    lineClamp: getComputedStyle(element).getPropertyValue("-webkit-line-clamp"),
  }))).toMatchObject({ textLength: expect.any(Number), overflow: "visible", lineClamp: "none" });
  expect((await bubble.textContent())?.length ?? 0).toBeGreaterThan(3600);
});

test("model switch stays in the composer while provider credentials stay in settings", async ({ page }, testInfo) => {
  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  if (await manager.isVisible()) await manager.getByRole("button", { name: "载入预制示例" }).click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(page.getByRole("button", { name: "切换模型" })).toBeVisible();
  await expect(page.getByText("深度思考", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Enter 发送 · 文档会随对话一起消化", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "上传文档作为对话上下文" })).toBeVisible();
  await expect(page.getByText("DeepSeek · 管理员配置", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "从一个问题开始构建你的知识体系" })).toBeVisible();
  await mkdir(testInfo.outputDir, { recursive: true });
  const composerImage = testInfo.outputPath("chat-composer.png");
  await page.locator(".chat-workspace").screenshot({ path: composerImage, animations: "disabled" });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "模型与供应商" }).click();
  const panel = page.locator(".settings-panel");
  await expect(panel).toBeVisible();
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect((panelBox?.x ?? 0) + (panelBox?.width ?? 0)).toBeLessThanOrEqual(1440);
  expect((panelBox?.y ?? 0) + (panelBox?.height ?? 0)).toBeLessThanOrEqual(900);
  await expect(page.locator(".settings-current-model")).toHaveCount(0);
  const providerSettings = page.locator(".provider-settings");
  await expect(providerSettings).toBeVisible();
  await providerSettings.getByRole("tab", { name: /个人 API Key/ }).click();
  await expect(providerSettings.locator(".provider-picker").getByRole("tab")).toHaveCount(5);
  await expect(providerSettings.getByRole("tab", { name: /阿里云百炼/ })).toBeVisible();
  await expect(providerSettings.getByRole("tab", { name: /DeepSeek/ })).toBeVisible();
  await expect(providerSettings.getByLabel("DeepSeek 配置")).toBeVisible();
  const modelTextSize = await providerSettings.locator(".provider-picker button strong").first().evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  expect(modelTextSize).toBeGreaterThanOrEqual(11);
  const settingsImage = testInfo.outputPath("provider-settings.png");
  await page.locator(".settings-content").screenshot({ path: settingsImage, animations: "disabled" });

  const manifestPath = testInfo.outputPath("visual-check.json");
  await writeFile(manifestPath, JSON.stringify({
    images: [composerImage, settingsImage],
    criteria: [
      "空会话引导语、模型切换、键盘提示与发送按钮布局紧凑且无重复供应商状态文案",
      "对话输入框提供直接模型切换，设置页集中管理供应商、密钥和模型启用范围",
      "当前选择、供应商状态、密钥输入、模型勾选和保存动作层级清晰",
      "设置页使用知径主题色，文字无截断和重叠",
    ],
  }, null, 2));
  console.log(`VISUAL_CHECK_MANIFEST=${manifestPath}`);
});

test("drafts, search, archive and trash semantics are persistent and distinct", async ({ page }) => {
  await openPresetWorkspace(page, { conversations: true });
  const composer = page.getByRole("textbox", { name: "消息输入框" });
  await composer.fill("这是一段尚未发送、需要保留的草稿");
  await page.getByRole("button", { name: /分布式训练原理/ }).click();
  await expect(composer).toHaveValue("");
  await page.getByRole("button", { name: /vLLM 推理优化/ }).click();
  await expect(composer).toHaveValue("这是一段尚未发送、需要保留的草稿");

  const historySearch = page.getByPlaceholder("搜索标题或消息内容");
  await historySearch.fill("PagedAttention 碎片");
  await expect(page.getByRole("button", { name: /vLLM 推理优化/ })).toBeVisible();
  await historySearch.fill("PagedAttention NCCL");
  await expect(page.getByText("没有匹配的对话", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "归档空间" }).click();
  await expect(page.getByText(/归档用于长期保存并继续作为知识来源；回收站内容不参与知识检索/)).toBeVisible();
  await page.getByRole("tab", { name: /回收站/ }).click();
  await expect(page.getByText("回收站为空", { exact: true })).toBeVisible();
});
