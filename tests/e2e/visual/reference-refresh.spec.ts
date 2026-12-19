import { expect, test } from "@playwright/test";
import { openPresetWorkspace } from "../helpers/workspace";

test("reference-led workbench keeps the three-column hierarchy and usable actions", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1848, height: 1334 });
  await openPresetWorkspace(page, { conversations: true });

  const rail = page.getByRole("complementary", { name: "全局导航" });
  const knowledge = page.getByRole("complementary", { name: "知识树" });
  const history = page.getByRole("complementary", { name: "对话列表" });
  const chat = page.getByRole("region", { name: "AI 对话区" });
  for (const part of [rail, knowledge, history, chat]) await expect(part).toBeVisible();

  const boxes = await Promise.all([rail, knowledge, history, chat].map((part) => part.boundingBox()));
  expect(boxes.every(Boolean)).toBeTruthy();
  expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x + 1);
  expect(boxes[1]!.x + boxes[1]!.width).toBeLessThanOrEqual(boxes[2]!.x + 1);
  expect(boxes[2]!.x + boxes[2]!.width).toBeLessThanOrEqual(boxes[3]!.x + 1);

  expect(await rail.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await page.locator(".message-row.user .message-bubble").first().evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(23, 36, 60)");
  await expect(knowledge.getByRole("button", { name: "在主题下添加知识点" })).toHaveCount(0);
  await expect(knowledge.getByText("点击名称查看文档，右键可新增或编辑节点")).toBeVisible();
  await expect(history.getByRole("button", { name: /消化历史对话/ })).toBeVisible();
  await page.locator(".workspace-shell").screenshot({ path: testInfo.outputPath("workbench-reference.png"), animations: "disabled" });
});

test("digest review uses clear selection states and honest prototype feedback", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 950 });
  await page.route("**/api/knowledge-digests/preview", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      jobId: "reference-digest", status: "preview", providerId: "deepseek", modelId: "deepseek-flash", chunks: [], warnings: [],
      stats: { extractedConcepts: 1, extractedRelations: 0, matchedExisting: 0, rejectedWithoutEvidence: 0 },
      candidates: [{
        id: "reference-candidate", operation: "create_node", title: "新建知识点：PagedAttention", nodeTitle: "PagedAttention", temporaryNodeId: "reference-paged", parentNodeId: "kv",
        summary: "通过分页块表管理 KV Cache。", keyPoints: ["理解分页缓存"], confidence: 0.9, risk: "low", defaultSelected: true,
        evidence: [{ conversationId: "conversation-vllm", messageId: "2", role: "assistant", quote: "PagedAttention 使用分页块表管理 KV Cache", start: 0, end: 38, fingerprint: "reference" }],
        reason: "建议补充为 KV Cache 优化的下级节点。",
      }],
    }),
  }));
  await openPresetWorkspace(page, { conversations: true });
  await page.getByRole("button", { name: /消化历史对话/ }).click();
  await page.locator(".conversation-item").first().click();
  await page.getByRole("button", { name: "确认并提炼" }).click();
  const panel = page.locator(".digest-panel");
  await expect(panel.getByRole("heading", { name: /消化知识来源 · 候选审核/ })).toBeVisible();
  await expect(panel.locator(".digest-card")).toHaveCount(1);
  await expect(panel).not.toContainText("审核演示");
  for (const checkbox of await panel.locator(".digest-card-selector input").all()) await checkbox.check();
  await panel.getByRole("button", { name: "批量采纳" }).click();
  await expect(panel.locator(".digest-card.accept")).toHaveCount(1);
  await expect(panel.getByRole("button", { name: "完成审核", exact: true })).toBeEnabled();
  await panel.screenshot({ path: testInfo.outputPath("digest-reference.png"), animations: "disabled" });
});

test("profile shows real local-state metrics and provider privacy boundary", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.goto("/");
  await page.getByRole("button", { name: "个人账户详情" }).click();
  const panel = page.locator(".profile-panel");
  await expect(panel.getByRole("heading", { name: "个人账户详情" })).toBeVisible();
  await expect(panel.locator(".profile-grid > div")).toHaveCount(3);
  await expect(panel.getByText(/消息会发送给设置中选定的模型供应商/)).toBeVisible();
  await expect(panel).not.toContainText("example.com");
  await panel.screenshot({ path: testInfo.outputPath("profile-reference.png"), animations: "disabled" });
  await panel.getByRole("button", { name: /管理本地数据/ }).click();
  await expect(page.getByRole("heading", { name: "数据管理" })).toBeVisible();
});
