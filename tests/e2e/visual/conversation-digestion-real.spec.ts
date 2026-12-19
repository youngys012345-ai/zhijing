import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test.skip(process.env.RUN_REAL_DIGEST_E2E !== "1", "真实管理员模型测试仅在显式开启时运行");
test.setTimeout(240_000);

const nodes = [
  { id: "ai", title: "AI Infra", additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } },
  { id: "paged", title: "PagedAttention", primaryParentId: "ai", additionalParentIds: [], depth: 1, position: { x: -220, y: 156 } },
  { id: "batch", title: "连续批处理", primaryParentId: "ai", additionalParentIds: [], depth: 1, position: { x: 0, y: 156 } },
  { id: "tensor", title: "张量并行", primaryParentId: "ai", additionalParentIds: [], depth: 1, position: { x: 220, y: 156 } },
];

const conversations = [
  {
    id: "real-ui-paged", title: "PagedAttention 深入讨论", updatedAt: "刚刚", tags: [], providerId: "deepseek", modelId: "deepseek-flash",
    messages: [
      { id: 1, role: "user", text: "PagedAttention 的块表与分页机制分别有什么作用？", time: "10:00" },
      { id: 2, role: "ai", text: "PagedAttention 把逻辑连续的 KV Cache 切成固定大小的逻辑块，再通过块表映射到可以离散存放的物理块。请求因此可以按需申请显存，不必按最大序列长度预留连续空间，能够减少外部碎片和预留浪费。", time: "10:01", providerId: "deepseek", modelId: "deepseek-flash" },
      { id: 3, role: "user", text: "并行采样时还能复用吗？", time: "10:02" },
      { id: 4, role: "ai", text: "并行采样或 beam search 可以共享相同提示词对应的物理块；只有某个序列需要修改共享块时才进行写时复制。这使多个候选序列不必重复保存全部提示词缓存。", time: "10:03", providerId: "deepseek", modelId: "deepseek-flash" },
    ],
  },
  {
    id: "real-ui-batch", title: "连续批处理调度", updatedAt: "刚刚", tags: [], providerId: "deepseek", modelId: "deepseek-flash",
    messages: [
      { id: 11, role: "user", text: "连续批处理为什么比静态批处理吞吐更高？", time: "10:10" },
      { id: 12, role: "ai", text: "静态批处理通常要等待批次内最长序列完成。连续批处理会在每个解码步移除已结束序列并补入新请求，从而减少 GPU 空转。调度器需要在首 token 延迟、token 间延迟与整体吞吐之间做权衡。", time: "10:11", providerId: "deepseek", modelId: "deepseek-flash" },
      { id: 13, role: "user", text: "它和抢占有什么关系？", time: "10:12" },
      { id: 14, role: "ai", text: "当显存不足或高优先级请求到达时，调度器可以暂停、交换或重计算部分低优先级序列。抢占策略会影响公平性、尾延迟以及 KV Cache 的迁移成本。", time: "10:13", providerId: "deepseek", modelId: "deepseek-flash" },
    ],
  },
  {
    id: "real-ui-tensor", title: "张量并行通信", updatedAt: "刚刚", tags: [], providerId: "deepseek", modelId: "deepseek-flash",
    messages: [
      { id: 21, role: "user", text: "张量并行的主要通信代价是什么？", time: "10:20" },
      { id: 22, role: "ai", text: "张量并行把单层权重和矩阵计算切分到多张 GPU，层间经常需要 AllReduce 或 AllGather。并行度提高后，跨卡通信可能抵消计算收益，因此互联拓扑与带宽直接影响扩展效率。", time: "10:21", providerId: "deepseek", modelId: "deepseek-flash" },
      { id: 23, role: "user", text: "什么时候不应该继续提高并行度？", time: "10:22" },
      { id: 24, role: "ai", text: "当单卡已经能够容纳分片，并且新增 GPU 带来的计算时间下降小于集合通信时间增长时，继续提高张量并行度通常得不偿失。跨节点链路明显慢于节点内互联时尤其需要谨慎。", time: "10:23", providerId: "deepseek", modelId: "deepseek-flash" },
    ],
  },
];

const documents = {
  paged: { summary: "分页管理 KV Cache。", sections: [], keyPoints: ["降低显存碎片"] },
  batch: { summary: "动态组织推理请求。", sections: [], keyPoints: ["提高 GPU 利用率"] },
  tensor: { summary: "跨 GPU 切分单层计算。", sections: [], keyPoints: ["支持大模型推理"] },
};

const snapshot = { conversations, knowledgeNodes: nodes, importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: documents, knowledgeQaMessages: [], knowledgeRevision: 0, digestAudits: [] };
const workbench = {
  ...snapshot,
  panelWidths: { knowledge: 440, history: 330 },
  chatDefaults: { providerId: "deepseek", modelId: "deepseek-flash" },
  activeKnowledgeLibraryId: "library-ai",
  knowledgeLibraries: [{ id: "library-ai", name: "AI Infra 学习地图", description: "真实消化测试", createdAt: "2026-09-30T00:00:00.000Z", updatedAt: "2026-09-30T00:00:00.000Z", snapshot }],
};

test("current product creates review candidates through the real administrator model", async ({ page }, testInfo) => {
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);

  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  for (const title of conversations.map((conversation) => conversation.title)) await page.locator(".conversation-item", { hasText: title }).click();

  const responsePromise = page.waitForResponse((response) => response.url().includes("/api/knowledge-digests/preview") && response.request().method() === "POST" && response.ok(), { timeout: 210_000 });
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  const progress = panel.getByRole("progressbar", { name: "知识消化预计进度" });
  await expect(panel.getByRole("button", { name: /切换消化模型/ })).toHaveCount(0);
  await expect(panel.getByRole("status", { name: /本次消化模型/ })).toBeVisible();
  const runtimeScreenshot = testInfo.outputPath("real-digest-runtime-progress.png");
  await panel.screenshot({ path: runtimeScreenshot, animations: "disabled" });
  const progressSamples: number[] = [];
  for (let index = 0; index < 12; index += 1) {
    if (!await progress.isVisible().catch(() => false)) break;
    progressSamples.push(Number(await progress.getAttribute("aria-valuenow")));
    await page.waitForTimeout(250);
  }

  const response = await responsePromise;
  const payload = await response.json() as {
    modelId?: string;
    candidates?: unknown[];
    contextStrategy?: { outputTokens?: number; overflowRetries?: number };
    orchestration?: {
      mode?: string;
      framework?: string;
      runs?: Array<{ frameworkVersion?: string; workflowId?: string; durationMs?: number; events?: string[] }>;
    };
  };
  expect(response.ok()).toBeTruthy();
  expect(payload.modelId).toBe("deepseek-flash");
  expect(payload.contextStrategy?.outputTokens ?? 0).toBeGreaterThanOrEqual(1_024);
  expect(payload.contextStrategy?.outputTokens ?? 0).toBeLessThanOrEqual(8_192);
  expect(payload.candidates?.length ?? 0).toBeGreaterThan(0);
  expect(payload.orchestration?.mode).toBe("required");
  expect(payload.orchestration?.framework).toBe("openjiuwen");
  expect(payload.orchestration?.runs?.length ?? 0).toBeGreaterThan(0);
  expect(payload.orchestration?.runs?.every((run) => run.frameworkVersion === "0.1.22" && Boolean(run.workflowId) && Number(run.durationMs) > 0)).toBeTruthy();
  expect(progressSamples[0]).toBeLessThanOrEqual(15);
  expect(new Set(progressSamples).size).toBeGreaterThanOrEqual(3);
  expect(progressSamples.every((value, index) => index === 0 || value >= progressSamples[index - 1])).toBeTruthy();

  await expect(panel.locator(".digest-card").first()).toBeVisible({ timeout: 20_000 });
  const agentTrace = panel.getByRole("status", { name: "openJiuwen Agent 运行轨迹" });
  await expect(agentTrace).toBeVisible();
  await expect(agentTrace).toContainText("openJiuwen Agent 编排已完成");
  await expect(agentTrace).toContainText("openJiuwen 0.1.22");
  await expect(agentTrace).toContainText(`${payload.orchestration?.runs?.length} 次工作流`);
  await expect(panel).not.toContainText("模型回答达到输出上限");
  await expect(panel).toContainText("从 3 个对话、12 条消息中整理");
  const reviewText = await panel.textContent() ?? "";
  const citedConversationCount = conversations.filter((conversation) => reviewText.includes(`对话《${conversation.title}》`)).length;
  expect(citedConversationCount).toBeGreaterThanOrEqual(2);
  await expect(panel).not.toContainText("· 消息");
  await expect(panel.getByRole("group", { name: "筛选审核项" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "采纳", exact: true }).first()).toBeVisible();
  await expect(panel.getByRole("button", { name: "否决", exact: true }).first()).toBeVisible();
  const screenshot = testInfo.outputPath("real-digest-review-candidates.png");
  await panel.screenshot({ path: screenshot, animations: "disabled" });
  await writeFile(testInfo.outputPath("real-digest-checklist.json"), JSON.stringify({
    modelId: payload.modelId,
    sourceConversationCount: conversations.length,
    candidateCount: payload.candidates?.length,
    orchestration: {
      mode: payload.orchestration?.mode,
      framework: payload.orchestration?.framework,
      runCount: payload.orchestration?.runs?.length,
      frameworkVersions: [...new Set(payload.orchestration?.runs?.map((run) => run.frameworkVersion).filter(Boolean))],
      totalDurationMs: payload.orchestration?.runs?.reduce((total, run) => total + (run.durationMs ?? 0), 0),
    },
    progressSamples,
    screenshots: [runtimeScreenshot, screenshot],
    result: "pass",
  }, null, 2));
});
