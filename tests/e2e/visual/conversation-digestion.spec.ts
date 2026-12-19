import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const providerCatalog = {
  defaultProviderId: "deepseek",
  defaultModelId: "deepseek-flash",
  providers: [{
    id: "deepseek", name: "DeepSeek", description: "管理员模型", configured: true, catalogReadable: true, status: "ready", statusText: "服务端已配置",
    models: [
      { id: "deepseek-flash", name: "DeepSeek V4.1 Flash", description: "快速回答" },
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", description: "复杂知识抽取" },
    ],
  }, {
    id: "bailian", name: "阿里云百炼", description: "管理员模型", configured: true, catalogReadable: true, status: "ready", statusText: "服务端已配置",
    models: [{ id: "qwen3.8-max", name: "Qwen 3.8 Max", description: "当前聊天模型" }],
  }, ...["openai", "openrouter", "ollama"].map((id) => ({ id, name: id, description: "未配置", configured: false, catalogReadable: false, status: "unconfigured", statusText: "需要配置", models: [] }))],
};

const nodes = [
  { id: "ai", title: "AI Infra", additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } },
  { id: "kv", title: "KV Cache 优化", primaryParentId: "ai", additionalParentIds: [], depth: 1, position: { x: 0, y: 156 } },
];

const conversation = {
  id: "conversation-digest", title: "推理缓存讨论", updatedAt: "刚刚", tags: [],
  messages: [
    { id: 1, role: "user", text: "PagedAttention 为什么能降低显存碎片？", time: "10:00" },
    { id: 2, role: "ai", text: "PagedAttention 通过分页管理 KV Cache，减少连续显存分配造成的碎片。", time: "10:01", providerId: "bailian", modelId: "qwen3.8-max" },
  ],
  providerId: "bailian", modelId: "qwen3.8-max",
};

const snapshot = { conversations: [conversation], knowledgeNodes: nodes, importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: {}, knowledgeQaMessages: [], knowledgeRevision: 0, digestAudits: [] };
const workbench = {
  ...snapshot,
  panelWidths: { knowledge: 440, history: 330 },
  chatDefaults: { providerId: "bailian", modelId: "qwen3.8-max" },
  activeKnowledgeLibraryId: "library-ai",
  knowledgeLibraries: [{ id: "library-ai", name: "AI Infra", description: "测试知识库", createdAt: "2026-09-24T00:00:00.000Z", updatedAt: "2026-09-24T00:00:00.000Z", snapshot }],
};

const preview = {
  jobId: "digest-test", status: "preview", providerId: "deepseek", modelId: "deepseek-flash", chunks: [{ id: "chunk-1", messageCount: 2, estimatedTokens: 80 }], warnings: [],
  orchestration: { mode: "required", framework: "openjiuwen", runs: [{ frameworkVersion: "0.1.22", workflowId: "zhijing_source_linked_extraction_test", durationMs: 2180, events: ["workflow_started", "llm_extraction_completed", "workflow_completed"] }] },
  stats: { extractedConcepts: 1, extractedRelations: 0, matchedExisting: 0, rejectedWithoutEvidence: 0 },
  candidates: [{
    id: "create-digest-paged", operation: "create_node", title: "新建知识点：PagedAttention", nodeTitle: "PagedAttention", temporaryNodeId: "digest-paged", parentNodeId: "kv",
    summary: "通过分页管理 KV Cache，降低连续显存分配造成的碎片。", keyPoints: ["理解分页式缓存管理"], confidence: 0.92, risk: "low", defaultSelected: true,
    evidence: [{ conversationId: "conversation-digest", messageId: "2", role: "assistant", quote: "PagedAttention 通过分页管理 KV Cache", start: 0, end: 36, fingerprint: "evidence-test" }],
    reason: "未匹配到已有节点，建议作为 KV Cache 优化的下级知识点。",
  }],
};

test("real digestion preview applies an accepted candidate and archives its source conversation", async ({ page }, testInfo) => {
  test.slow();
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  let finishPreview!: () => void;
  let submittedDigestModel: { providerId?: string; modelId?: string } = {};
  const previewGate = new Promise<void>((resolve) => { finishPreview = resolve; });
  await page.route("**/api/knowledge-digests/preview", async (route) => {
    submittedDigestModel = route.request().postDataJSON() as { providerId?: string; modelId?: string };
    await previewGate;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(preview) });
  });
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  const modelSwitch = page.getByRole("button", { name: /消化模型.*DeepSeek V4\.1 Flash/ });
  await expect(modelSwitch).toBeVisible();
  await modelSwitch.click();
  await expect(page.getByRole("listbox", { name: "选择消化模型" })).toBeVisible();
  await page.getByRole("option", { name: /DeepSeek V4\.1 Flash/ }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  await expect(panel).toHaveAttribute("aria-busy", "true");
  await expect(panel).toContainText("正在整理知识来源");
  await expect(panel).toContainText("这里只生成预览，不会直接修改知识库");
  await expect(panel).toContainText("DeepSeek · DeepSeek V4.1 Flash");
  await expect(panel.getByRole("button", { name: /切换消化模型/ })).toHaveCount(0);
  await expect(panel.getByRole("status", { name: /本次消化模型 DeepSeek DeepSeek V4\.1 Flash/ })).toBeVisible();
  await expect(panel).toContainText("提炼开始后不可切换");
  await expect(panel).not.toContainText("默认消化模型");
  const progress = panel.getByRole("progressbar", { name: "知识消化预计进度" });
  const initialProgress = Number(await progress.getAttribute("aria-valuenow"));
  expect(initialProgress).toBeLessThanOrEqual(3);
  await page.waitForTimeout(700);
  const laterProgress = Number(await progress.getAttribute("aria-valuenow"));
  expect(laterProgress).toBeGreaterThan(initialProgress);
  expect(laterProgress - initialProgress).toBeLessThanOrEqual(8);
  expect(submittedDigestModel).toMatchObject({ providerId: "deepseek", modelId: "deepseek-flash" });
  await expect(panel).not.toContainText("审核演示");
  const runtimeScreenshot = testInfo.outputPath("digest-runtime-progress.png");
  await panel.screenshot({ path: runtimeScreenshot, animations: "disabled" });
  finishPreview();

  await expect(panel).toHaveAttribute("aria-busy", "false");
  await expect(panel).toContainText("新建知识点：PagedAttention");
  await expect(panel.locator(".digest-confidence")).toContainText("置信度92%");
  await expect(panel).toContainText("证据来源：对话《推理缓存讨论》");
  const agentTrace = panel.getByRole("status", { name: "openJiuwen Agent 运行轨迹" });
  await expect(agentTrace).toBeVisible();
  await expect(agentTrace).toContainText("openJiuwen Agent 编排已完成");
  await expect(agentTrace).toContainText("openJiuwen 0.1.22");
  await expect(agentTrace).toContainText("1 次工作流 · 2.2 秒");
  const traceBox = await agentTrace.boundingBox();
  const filterBox = await panel.getByRole("group", { name: "筛选审核项" }).boundingBox();
  expect(traceBox).not.toBeNull();
  expect(filterBox).not.toBeNull();
  expect(filterBox!.y - (traceBox!.y + traceBox!.height)).toBeGreaterThanOrEqual(-2);
  const traceScreenshot = testInfo.outputPath("digest-openjiuwen-trace.png");
  await agentTrace.screenshot({ path: traceScreenshot, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(agentTrace).toBeVisible();
  expect(await agentTrace.locator("ol").evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(2);
  expect(await agentTrace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBeTruthy();
  const mobileTraceScreenshot = testInfo.outputPath("digest-openjiuwen-trace-mobile.png");
  await agentTrace.screenshot({ path: mobileTraceScreenshot, animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(panel).not.toContainText("消息 2");
  const filters = panel.getByRole("group", { name: "筛选审核项" });
  await expect(filters.getByRole("button", { name: /^全部\s*1$/ })).toBeVisible();
  await expect(filters.getByRole("button", { name: /^新增节点\s*1$/ })).toBeVisible();
  await expect(filters.getByRole("button", { name: /^修改节点\s*0$/ })).toBeVisible();
  await expect(filters.getByRole("button", { name: /^新增关联\s*0$/ })).toBeVisible();
  await expect(filters.getByRole("button", { name: /^修改关联\s*0$/ })).toBeVisible();
  await filters.getByRole("button", { name: /^修改节点\s*0$/ }).click();
  await expect(panel).toContainText("这个分类暂时没有审核项");
  await filters.getByRole("button", { name: /^全部\s*1$/ }).click();
  const acceptAction = panel.getByRole("button", { name: "采纳", exact: true });
  const rejectAction = panel.getByRole("button", { name: "否决", exact: true });
  await expect(acceptAction).toBeVisible();
  await expect(rejectAction).toBeVisible();
  expect(await acceptAction.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  expect(await rejectAction.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  const candidateCheckbox = panel.getByLabel("选择审核项 新建知识点：PagedAttention");
  await candidateCheckbox.check();
  await expect(panel).toContainText("已选择 1 项");
  await expect(panel).toContainText("已审核 0/1");
  await expect(panel.getByRole("button", { name: "批量采纳" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "批量否决" })).toBeVisible();
  await candidateCheckbox.uncheck();
  await expect(panel.getByRole("toolbar", { name: "批量审核操作" })).toHaveCount(0);
  await expect(panel).toContainText("已审核 0/1");

  await panel.getByRole("button", { name: "编辑后采纳" }).click();
  let titleEditor = panel.getByLabel("编辑节点名称 新建知识点：PagedAttention");
  let summaryEditor = panel.getByLabel("编辑知识卡片描述 新建知识点：PagedAttention");
  await titleEditor.fill("不会保存的临时名称");
  await summaryEditor.fill("不会保存的临时描述");
  await panel.getByRole("button", { name: "取消编辑" }).click();
  await expect(panel).toContainText("新建知识点：PagedAttention");
  await expect(panel).toContainText("通过分页管理 KV Cache，降低连续显存分配造成的碎片。");
  await expect(panel).toContainText("已审核 0/1");

  await panel.getByRole("button", { name: "编辑后采纳" }).click();
  titleEditor = panel.getByLabel("编辑节点名称 新建知识点：PagedAttention");
  summaryEditor = panel.getByLabel("编辑知识卡片描述 新建知识点：PagedAttention");
  await expect(titleEditor).toHaveValue("PagedAttention");
  await expect(summaryEditor).toHaveValue("通过分页管理 KV Cache，降低连续显存分配造成的碎片。");
  await titleEditor.fill("PagedAttention 分页缓存");
  await summaryEditor.fill("通过块表映射离散物理块，降低 KV Cache 的显存碎片与预留浪费。");
  const editorScreenshot = testInfo.outputPath("digest-candidate-editor.png");
  await panel.locator(".digest-card-editor").screenshot({ path: editorScreenshot, animations: "disabled" });
  await panel.getByRole("button", { name: "完成编辑并采纳" }).click();
  await expect(panel).toContainText("已修改并采纳");
  await expect(panel).toContainText("已审核 1/1");
  await expect(panel).toContainText("新建知识点：PagedAttention 分页缓存");
  const screenshot = testInfo.outputPath("digest-review-panel.png");
  await panel.screenshot({ path: screenshot, animations: "disabled" });

  await panel.getByRole("button", { name: "完成审核", exact: true }).click();
  const confirmation = page.locator(".digest-commit-confirmation");
  await expect(confirmation).toContainText("1新增节点");
  await confirmation.getByRole("button", { name: "最终确认写入" }).click();
  await expect(panel).toHaveCount(0);
  const graphReview = page.getByRole("status", { name: "本次消化变更复核" });
  await expect(graphReview).toContainText("已写入 1 项变更");
  await expect(graphReview).not.toContainText("改动节点与新关系保持高亮");
  await expect(graphReview.getByRole("button", { name: "全部撤销" })).toBeVisible();
  await expect(graphReview.getByRole("button", { name: "完成复核" })).toBeVisible();
  const graphReviewBox = await graphReview.boundingBox();
  expect(graphReviewBox).not.toBeNull();
  expect(graphReviewBox?.height ?? 999).toBeLessThanOrEqual(54);
  const reviewTitleStyle = await graphReview.locator("strong").evaluate((element) => ({
    overflow: getComputedStyle(element).overflow,
    textOverflow: getComputedStyle(element).textOverflow,
    whiteSpace: getComputedStyle(element).whiteSpace,
    fullyVisible: element.scrollWidth <= element.clientWidth,
  }));
  expect(reviewTitleStyle).toEqual({ overflow: "visible", textOverflow: "clip", whiteSpace: "nowrap", fullyVisible: true });
  const changedNode = page.locator('.knowledge-view-graph .react-flow__node[data-id="digest-paged"]');
  const mutedNode = page.locator('.knowledge-view-graph .react-flow__node[data-id="ai"]');
  await expect(changedNode).toHaveCSS("opacity", "1");
  await expect(mutedNode).toHaveCSS("opacity", "0.18");
  await expect(page.getByRole("application").getByText("PagedAttention 分页缓存", { exact: true })).toBeVisible();
  await expect(page.locator(".conversation-item", { hasText: "推理缓存讨论" })).toHaveCount(0);
  const graphReviewScreenshot = testInfo.outputPath("digest-graph-review.png");
  await page.locator(".knowledge-view-graph .knowledge-graph").screenshot({ path: graphReviewScreenshot, animations: "disabled" });
  await page.waitForTimeout(400);
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  expect(persisted.data.conversations[0].archived).toBe(true);
  expect(persisted.data.conversations[0].tags).toContain("digest-paged");
  expect(persisted.data.knowledgeRevision).toBe(1);
  expect(persisted.data.digestAudits).toHaveLength(1);
  expect(persisted.data.digestAudits[0].jobId).toBe("digest-test");
  expect(persisted.data.digestJobs[0].status).toBe("committed");
  expect(persisted.data.knowledgeLibraries[0].snapshot.knowledgeNodes.some((node: { id: string }) => node.id === "digest-paged")).toBe(true);
  expect(persisted.data.knowledgeLibraries[0].snapshot.digestJobs[0].status).toBe("committed");

  await page.getByRole("button", { name: "归档空间" }).click();
  const archivePanel = page.locator(".conversation-manager");
  await expect(archivePanel).toContainText("推理缓存讨论");
  await archivePanel.getByRole("button", { name: "关闭对话管理" }).click();

  await page.getByRole("tab", { name: "列表" }).click();
  await expect(page.locator(".knowledge-view-list")).toContainText("PagedAttention 分页缓存");
  await page.getByRole("tab", { name: "图谱" }).click();
  await expect(graphReview).toBeVisible();

  await graphReview.getByRole("button", { name: "全部撤销" }).click();
  await expect(graphReview).toHaveCount(0);
  await expect(page.getByRole("application").getByText("PagedAttention 分页缓存", { exact: true })).toHaveCount(0);
  await expect(page.locator(".conversation-item", { hasText: "推理缓存讨论" })).toBeVisible();

  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  const audit = page.getByLabel("知识消化审计记录");
  await expect(audit).toContainText("1 项知识变更");
  await expect(audit).toContainText("当前知识库 · 图谱版本 2");
  await audit.screenshot({ path: testInfo.outputPath("digest-audit-record.png"), animations: "disabled" });
  await page.locator(".settings-panel").screenshot({ path: testInfo.outputPath("digest-audit-settings.png"), animations: "disabled" });
  await expect(audit).toContainText("已撤销");
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.waitForTimeout(350);
  const restored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  expect(restored.data.knowledgeNodes).toHaveLength(2);
  expect(restored.data.conversations[0].tags).toEqual([]);
  expect(restored.data.conversations[0].archived).toBe(false);
  expect(restored.data.digestAudits[0].revertedAt).toBeTruthy();
  await writeFile(testInfo.outputPath("digest-visual-checklist.json"), JSON.stringify({ domChecks: 44, screenshots: [runtimeScreenshot, editorScreenshot, screenshot, graphReviewScreenshot], result: "pass" }, null, 2));
});

test("digest progress remains monotonic through the fourth stage", async ({ page }, testInfo) => {
  test.slow();
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  let finishPreview!: () => void;
  const previewGate = new Promise<void>((resolve) => { finishPreview = resolve; });
  await page.route("**/api/knowledge-digests/preview", async (route) => {
    await previewGate;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(preview) });
  });
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  const progress = panel.getByRole("progressbar", { name: "知识消化预计进度" });
  const progressSamples: number[] = [];
  for (let index = 0; index < 34; index += 1) {
    progressSamples.push(Number(await progress.getAttribute("aria-valuenow")));
    await page.waitForTimeout(500);
  }

  expect(Math.max(...progressSamples)).toBeGreaterThanOrEqual(75);
  expect(progressSamples.every((value, index) => index === 0 || value >= progressSamples[index - 1])).toBeTruthy();
  await expect(panel).toContainText("正在校验证据并生成审核项");
  const screenshot = testInfo.outputPath("digest-progress-stage-four.png");
  await panel.screenshot({ path: screenshot, animations: "disabled" });

  finishPreview();
  await expect(panel).toContainText("新建知识点：PagedAttention");
  await writeFile(testInfo.outputPath("digest-progress-monotonic.json"), JSON.stringify({ progressSamples, minimumStageReached: 4, result: "pass" }, null, 2));
});

test("checkbox selection is independent from review decisions and supports batch actions", async ({ page }, testInfo) => {
  const batchPreview = {
    ...preview,
    jobId: "digest-batch-test",
    candidates: [
      preview.candidates[0],
      {
        ...preview.candidates[0],
        id: "create-digest-block-table",
        title: "新建知识点：块表",
        nodeTitle: "块表",
        temporaryNodeId: "digest-block-table",
        summary: "负责把逻辑 KV Cache 块映射到离散的物理块。",
      },
    ],
  };
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.route("**/api/knowledge-digests/preview", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(batchPreview) }));
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  const footerReview = panel.getByRole("button", { name: "完成审核", exact: true });
  await expect(footerReview).toBeEnabled();
  await expect(panel.getByRole("button", { name: "全选", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "全部采纳", exact: true })).toBeVisible();
  await expect(panel).not.toContainText("左侧方框仅用于批量选择");
  const filterBar = panel.locator(".digest-filter-bar");
  const filterBox = await filterBar.boundingBox();
  const selectAllBox = await panel.getByRole("button", { name: "全选", exact: true }).boundingBox();
  expect(filterBox && selectAllBox && selectAllBox.x > filterBox.x + filterBox.width / 2).toBeTruthy();
  await filterBar.screenshot({
    path: testInfo.outputPath("digest-filter-select-all.png"),
  });
  const first = panel.getByLabel("选择审核项 新建知识点：PagedAttention");
  const second = panel.getByLabel("选择审核项 新建知识点：块表");
  const firstCard = panel.locator(".digest-card", { hasText: "新建知识点：PagedAttention" });
  await expect(firstCard).toHaveCSS("opacity", "1");
  await panel.getByRole("button", { name: "全选", exact: true }).click();
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
  await panel.getByRole("button", { name: "取消全选", exact: true }).click();
  await expect(first).not.toBeChecked();
  await expect(second).not.toBeChecked();
  await first.check();
  await second.check();
  await expect(panel).toContainText("已选择 2 项");
  await expect(panel).toContainText("已审核 0/2");
  await panel.locator(".digest-batch-toolbar").screenshot({ path: testInfo.outputPath("digest-batch-toolbar.png"), animations: "disabled" });
  await panel.getByRole("button", { name: "批量采纳" }).click();
  await expect(panel).toContainText("已审核 2/2");
  await expect(panel.getByText("已采纳", { exact: true })).toHaveCount(2);
  await expect(panel.getByRole("toolbar", { name: "批量审核操作" })).toHaveCount(0);

  await first.check();
  await second.check();
  await panel.getByRole("button", { name: "批量否决" }).click();
  await expect(panel.getByText("已否决", { exact: true })).toHaveCount(2);
  await expect(panel).toContainText("已采纳 0 项");
  await expect(firstCard).toHaveCSS("opacity", "0.72");
  await expect(firstCard).toHaveCSS("filter", "saturate(0.35)");
  await firstCard.screenshot({ path: testInfo.outputPath("digest-rejected-card.png") });

  await panel.getByRole("button", { name: "全部采纳", exact: true }).click();
  await expect(panel.getByText("已采纳", { exact: true })).toHaveCount(2);
  await expect(panel.getByRole("button", { name: "已全部采纳", exact: true })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "完成审核", exact: true })).toBeEnabled();
});

test("cancelling a partial review keeps accepted changes and discards untouched candidates", async ({ page }) => {
  const partialPreview = {
    ...preview,
    jobId: "digest-partial-cancel-test",
    candidates: [
      preview.candidates[0],
      {
        ...preview.candidates[0],
        id: "create-digest-block-table",
        title: "新建知识点：块表",
        nodeTitle: "块表",
        temporaryNodeId: "digest-block-table",
        summary: "负责把逻辑 KV Cache 块映射到离散的物理块。",
      },
    ],
  };
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.route("**/api/knowledge-digests/preview", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(partialPreview) }));
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  await panel.locator(".digest-card", { hasText: "新建知识点：PagedAttention" }).getByRole("button", { name: "采纳", exact: true }).click();
  await expect(panel).toContainText("已审核 1/2");
  await panel.getByRole("button", { name: "取消", exact: true }).click();

  const confirmation = page.locator(".digest-commit-confirmation");
  await expect(confirmation).toContainText("未处理的候选已视为放弃");
  await confirmation.getByRole("button", { name: "写入已采纳项并退出" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("status", { name: "本次消化变更复核" })).toBeVisible();
  await expect(page.getByRole("application").getByText("PagedAttention", { exact: true })).toBeVisible();
  await expect(page.getByRole("application").getByText("块表", { exact: true })).toHaveCount(0);

  await page.waitForTimeout(450);
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  expect(persisted.data.digestJobs[0].status).toBe("committed");
  expect(persisted.data.knowledgeLibraries[0].snapshot.digestJobs[0].status).toBe("committed");
  expect(persisted.data.knowledgeLibraries[0].snapshot.knowledgeNodes.some((node: { id: string }) => node.id === "digest-paged")).toBe(true);
  expect(persisted.data.knowledgeLibraries[0].snapshot.knowledgeNodes.some((node: { id: string }) => node.id === "digest-block-table")).toBe(false);

  await page.getByRole("status", { name: "本次消化变更复核" }).getByRole("button", { name: "完成复核" }).click();
  await page.waitForTimeout(450);
  await expect(page.locator(".digest-panel")).toHaveCount(0);
  await expect(page.getByText("这次没有生成可审核结果", { exact: true })).toHaveCount(0);
});

test("digest review and editor remain usable on a narrow viewport", async ({ page }, testInfo) => {
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.route("**/api/knowledge-digests/preview", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(preview) }));
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  await expect(panel.locator(".digest-card")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByRole("button", { name: "编辑后采纳" }).click();
  const completeEdit = panel.getByRole("button", { name: "完成编辑并采纳" });
  await expect(completeEdit).toBeVisible();
  await expect(panel.getByRole("button", { name: "取消编辑" })).toBeVisible();
  const overflow = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await completeEdit.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: testInfo.outputPath("digest-mobile-editor.png"), animations: "disabled" });
  await completeEdit.click();
  await expect(panel).toContainText("已修改并采纳");
});

test("digest preview automatically retries one recoverable failure without losing the selected conversations", async ({ page }) => {
  const selectedConversations = [
    conversation,
    { ...conversation, id: "conversation-digest-2", title: "连续批处理讨论", messages: conversation.messages.map((message) => ({ ...message, id: message.id + 10 })) },
    { ...conversation, id: "conversation-digest-3", title: "推理量化讨论", messages: conversation.messages.map((message) => ({ ...message, id: message.id + 20 })) },
  ];
  const selectedSnapshot = { ...snapshot, conversations: selectedConversations };
  const selectedWorkbench = { ...workbench, conversations: selectedConversations, knowledgeLibraries: workbench.knowledgeLibraries.map((library) => ({ ...library, snapshot: selectedSnapshot })) };
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  let previewRequests = 0;
  let submittedConversationIds: string[] = [];
  await page.route("**/api/knowledge-digests/preview", (route) => {
    previewRequests += 1;
    submittedConversationIds = (route.request().postDataJSON() as { conversations?: { id: string }[] }).conversations?.map((item) => item.id) ?? [];
    if (previewRequests === 1) return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ code: "PROVIDER_UNAVAILABLE", error: "模型供应商暂时不可用。" }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(preview) });
  });
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, selectedWorkbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.locator(".conversation-item", { hasText: "连续批处理讨论" }).click();
  await page.locator(".conversation-item", { hasText: "推理量化讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  await expect(panel).toContainText("新建知识点：PagedAttention");
  await expect(panel).toContainText("从 3 个对话、6 条消息中整理");
  expect(previewRequests).toBe(2);
  expect(submittedConversationIds).toEqual(["conversation-digest", "conversation-digest-2", "conversation-digest-3"]);
});

test("destructive digest changes are unselected by default and require an explicit second confirmation", async ({ page }) => {
  const destructivePreview = {
    ...preview,
    jobId: "digest-destructive-test",
    candidates: [{
      id: "remove-relation-kv-ai",
      operation: "remove_relation",
      title: "移除关系：AI Infra → KV Cache 优化",
      targetNodeId: "kv",
      relatedNodeId: "ai",
      relationKind: "primary",
      keyPoints: [],
      confidence: 0.98,
      risk: "high",
      defaultSelected: false,
      impact: { childCount: 0, relationCount: 1, knowledgeCardCount: 0 },
      evidence: [{ conversationId: "conversation-digest", messageId: "2", role: "assistant", quote: "PagedAttention 通过分页管理 KV Cache", start: 0, end: 36, fingerprint: "remove-evidence" }],
      reason: "来源明确纠正了这条关系。",
    }],
  };
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.route("**/api/knowledge-digests/preview", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(destructivePreview) }));
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  await expect(panel).toContainText("破坏性变更");
  await expect(panel).toContainText("高风险 · 默认不采纳");
  await expect(panel.getByText("1相关关系", { exact: true })).toBeVisible();
  const destructiveCard = panel.locator(".digest-card", { hasText: "移除关系：AI Infra → KV Cache 优化" });
  await expect(destructiveCard.getByLabel("选择审核项 移除关系：AI Infra → KV Cache 优化")).not.toBeChecked();
  await destructiveCard.getByRole("button", { name: "采纳", exact: true }).click();
  await panel.getByRole("button", { name: "完成审核", exact: true }).click();

  const confirmation = page.locator(".digest-commit-confirmation");
  await expect(confirmation).toContainText("确认执行包含删除或合并的变更？");
  await expect(confirmation).toContainText("1移除关系");
  const commit = confirmation.getByRole("button", { name: "确认并执行变更" });
  await expect(commit).toBeDisabled();
  await confirmation.getByLabel("我已核对破坏性变更及影响范围").check();
  await expect(commit).toBeEnabled();
  await commit.click();

  await expect(panel).toHaveCount(0);
  const graphReview = page.getByRole("status", { name: "本次消化变更复核" });
  await expect(graphReview).toContainText("已写入 1 项变更");
  await graphReview.getByRole("button", { name: "完成复核" }).click();
  await expect(graphReview).toHaveCount(0);
  await expect(page.getByText("这次没有生成可审核结果", { exact: true })).toHaveCount(0);

  await page.waitForTimeout(350);
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  const kvNode = persisted.data.knowledgeNodes.find((item: { id: string }) => item.id === "kv");
  expect(kvNode.primaryParentId).toBeUndefined();
  expect(kvNode.detached).toBe(true);
  expect(persisted.data.digestAudits[0].summary.removeRelation).toBe(1);
});

test("a running digest can be stopped without accepting a late preview response", async ({ page }) => {
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.route("**/api/knowledge-digests/preview", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(preview) }).catch(() => undefined);
  });
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.goto("/");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item", { hasText: "推理缓存讨论" }).click();
  await page.getByRole("button", { name: "确认并提炼" }).click();

  const panel = page.locator(".digest-panel");
  await expect(panel.getByRole("button", { name: "停止提炼" })).toBeVisible();
  await panel.getByRole("button", { name: "停止提炼" }).click();
  await expect(panel).toContainText("已停止本次提炼");
  await page.waitForTimeout(700);
  await expect(panel).not.toContainText("新建知识点：PagedAttention");
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  expect(persisted.data.digestJobs[0].status).toBe("cancelled");
  expect(persisted.data.knowledgeRevision).toBe(0);
});

test("refresh restores an interrupted digest with its original sources and an honest recovery message", async ({ page }) => {
  const interruptedJob = {
    id: "digest-refresh-test",
    libraryId: "library-ai",
    createdAt: "2026-09-29T10:00:00.000Z",
    updatedAt: "2026-09-29T10:00:00.000Z",
    status: "extracting",
    sourceConversationIds: ["conversation-digest"],
    sourceDocumentIds: [],
    baseRevision: 0,
    providerId: "deepseek",
    modelId: "deepseek-flash",
    candidates: [],
    decisions: {},
    drafts: {},
  };
  const persistedWorkbench = {
    ...workbench,
    digestJobs: [interruptedJob],
    knowledgeLibraries: workbench.knowledgeLibraries.map((library) => ({ ...library, snapshot: { ...library.snapshot, digestJobs: [interruptedJob] } })),
  };
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, persistedWorkbench);
  await page.goto("/");

  const panel = page.locator(".digest-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("页面刷新或关闭导致提炼中断");
  await expect(panel).toContainText("图谱没有被修改");
  await expect(panel.getByRole("button", { name: "重新提炼" })).toBeVisible();
  await page.waitForTimeout(350);
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  expect(stored.data.digestJobs[0].status).toBe("interrupted");
  expect(stored.data.digestJobs[0].sourceConversationIds).toEqual(["conversation-digest"]);
  expect(stored.data.knowledgeRevision).toBe(0);
});

test("refresh restores a ready preview together with its review decision and edited draft", async ({ page }) => {
  const readyJob = {
    id: "digest-ready-test",
    libraryId: "library-ai",
    createdAt: "2026-09-29T10:00:00.000Z",
    updatedAt: "2026-09-29T10:01:00.000Z",
    status: "ready",
    sourceConversationIds: ["conversation-digest"],
    sourceDocumentIds: [],
    baseRevision: 0,
    providerId: "deepseek",
    modelId: "deepseek-flash",
    candidates: preview.candidates,
    decisions: { "create-digest-paged": "edit" },
    drafts: { "create-digest-paged": "恢复后的 PagedAttention 编辑摘要" },
    titleDrafts: { "create-digest-paged": "恢复后的 PagedAttention 名称" },
  };
  const persistedWorkbench = {
    ...workbench,
    digestJobs: [readyJob],
    knowledgeLibraries: workbench.knowledgeLibraries.map((library) => ({ ...library, snapshot: { ...library.snapshot, digestJobs: [readyJob] } })),
  };
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, persistedWorkbench);
  await page.goto("/");

  const panel = page.locator(".digest-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("已审核 1/1");
  await expect(panel).toContainText("新建知识点：恢复后的 PagedAttention 名称");
  await expect(panel).toContainText("恢复后的 PagedAttention 编辑摘要");
  await panel.getByRole("button", { name: "继续编辑" }).click();
  await expect(panel.getByLabel("编辑节点名称 新建知识点：PagedAttention")).toHaveValue("恢复后的 PagedAttention 名称");
  await expect(panel.getByLabel("编辑知识卡片描述 新建知识点：PagedAttention")).toHaveValue("恢复后的 PagedAttention 编辑摘要");
  await expect(panel.getByRole("button", { name: "完成编辑并采纳" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "取消编辑" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "完成审核", exact: true })).toBeEnabled();
});
