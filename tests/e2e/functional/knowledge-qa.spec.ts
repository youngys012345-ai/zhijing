import { expect, test } from "@playwright/test";

const storageKey = "knowledge-workbench-data-v1";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ key }) => {
    localStorage.clear();
    sessionStorage.clear();
    const nodes = [
      { id: "ai", title: "AI Infra", primaryParentId: null, additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } },
      { id: "paged", title: "分页注意力（PagedAttention）", primaryParentId: "ai", additionalParentIds: [], depth: 1, position: { x: 280, y: 0 } },
    ];
    const conversations = [
      { id: "archived", title: "KV Cache 优化讨论", updatedAt: "刚刚", tags: ["paged"], archived: true, messages: [{ id: 1, role: "user", text: "显存碎片从哪里来？", time: "10:00" }, { id: 2, role: "ai", text: "分页块能减少 KV Cache 外部碎片。", time: "10:01" }] },
      { id: "live", title: "未归档讨论", updatedAt: "刚刚", tags: ["paged"], messages: [{ id: 3, role: "user", text: "不可见的未归档方案", time: "11:00" }], archived: false },
    ];
    const knowledgeDocuments = {
      ai: { summary: "AI 基础设施学习地图。", sections: [], keyPoints: [] },
      paged: { summary: "PagedAttention 使用分页块管理 KV Cache。", sections: [{ title: "显存管理", body: "按需分配分页块，减少连续显存预留和外部碎片。" }], keyPoints: ["KV Cache", "分页块"], sourceDocumentIds: ["paper"], mediaRefs: [{ assetId: "asset-block-table", caption: "PagedAttention KV Cache 分页块结构", altText: "逻辑块映射到物理块", sourceRefId: "image:asset-block-table" }], blocks: [{ id: "visual-image:asset-block-table", type: "image", assetId: "asset-block-table", caption: "PagedAttention KV Cache 分页块结构", altText: "逻辑块映射到物理块", sourceRefId: "image:asset-block-table" }, { id: "visual-ocr:asset-block-table", type: "quote", text: "logical block maps to physical block", attribution: "图片 OCR（模型识别，需人工核对）", sourceRefId: "image:asset-block-table" }] },
    };
    const sourceDocuments = [{ id: "paper", name: "PagedAttention 论文笔记.pdf", mimeType: "application/pdf", kind: "pdf", pageCount: 2, size: 120, content: "[第 1 页]\n研究背景。\n\n[第 2 页]\n分页块按需映射 KV Cache，并减少显存碎片。", uploadedAt: "今天" }];
    const snapshot = { conversations, knowledgeNodes: nodes, importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments, sourceDocuments, knowledgeQaMessages: [{ id: 1, role: "ai", text: "测试知识库问答" }], knowledgeRevision: 0, digestAudits: [], digestJobs: [] };
    localStorage.setItem(key, JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data: { ...snapshot, panelWidths: { knowledge: 440, history: 330 }, chatDefaults: { providerId: "deepseek", modelId: "deepseek-flash" }, knowledgeLibraries: [{ id: "qa-library", name: "QA 测试学习地图", description: "问答测试", createdAt: "今天", updatedAt: "刚刚", snapshot }], activeKnowledgeLibraryId: "qa-library" } }));
  }, { key: storageKey });
});

test("knowledge QA uses current-library evidence, renders citations, and never invents an empty-match answer", async ({ page }, testInfo) => {
  const requests: { question: string; sources: { kind: string; excerpt: string; nodeId: string }[] }[] = [];
  await page.route("**/api/knowledge-qa", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ answer: "PagedAttention 通过分页块管理 KV Cache，从而减少外部碎片。[1][2]", grounding: { claimCount: 1, citedClaimCount: 1, citationCoverage: 1, invalidCitationIndexes: [], status: "covered" } }) });
  });
  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  await manager.getByRole("button", { name: /进入工作台/ }).click();
  await page.getByRole("button", { name: "知识库问答" }).click();

  const workspace = page.getByLabel("知识库问答区");
  const input = workspace.getByRole("textbox", { name: "知识库问题输入框" });
  await input.fill("PagedAttention 如何减少 KV Cache 显存碎片？");
  await workspace.getByRole("button", { name: "发送知识库问题" }).click();
  await expect(workspace).toContainText("PagedAttention 通过分页块管理 KV Cache");
  await expect(workspace.locator(".rag-grounding-check")).toContainText("引用覆盖完整");
  await workspace.locator(".message-row.ai").last().screenshot({ path: testInfo.outputPath("knowledge-qa-grounding-result.png"), animations: "disabled" });
  await workspace.screenshot({ path: testInfo.outputPath("knowledge-qa-workspace.png"), animations: "disabled" });
  expect(requests).toHaveLength(1);
  expect(requests[0].sources.some((source) => source.kind === "archived-conversation")).toBe(true);
  expect(requests[0].sources.some((source) => source.kind === "source-document")).toBe(true);
  expect(requests[0].sources.some((source) => source.kind === "image")).toBe(true);
  expect(JSON.stringify(requests[0])).not.toContain("不可见的未归档方案");
  await expect(workspace.locator(".rag-source-grid button").filter({ hasText: "分页注意力" })).toHaveCount(4);
  await expect(workspace.locator(".rag-source-grid")).toContainText("来源文档");
  await expect(workspace.locator(".rag-source-grid")).toContainText("图片证据 · 定位原图");
  const documentSource = workspace.locator(".rag-source-grid button").filter({ hasText: "来源文档 · 第 2 页" });
  await expect(documentSource).toHaveCount(1);
  await documentSource.click();
  const evidenceViewer = page.getByRole("dialog").filter({ hasText: "SOURCE EVIDENCE" });
  await expect(evidenceViewer).toContainText("当前定位：第 2 页");
  await expect(evidenceViewer.locator("mark")).toContainText("分页块按需映射 KV Cache");
  expect(await evidenceViewer.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await evidenceViewer.screenshot({ path: testInfo.outputPath("knowledge-qa-document-evidence.png"), animations: "disabled" });
  await evidenceViewer.getByRole("button", { name: "完成核验" }).click();

  const imageSource = workspace.locator(".rag-source-grid button").filter({ hasText: "图片证据 · 定位原图" });
  await expect(imageSource).toHaveCount(1);
  await imageSource.click();
  const knowledgeDetail = page.getByRole("dialog").filter({ hasText: "KNOWLEDGE DOCUMENT" });
  await expect(knowledgeDetail).toContainText("分页注意力（PagedAttention）");
  const focusedImage = knowledgeDetail.locator('figure[data-asset-id="asset-block-table"]');
  await expect(focusedImage).toHaveAttribute("aria-current", "true");
  await expect(focusedImage).toHaveAccessibleName(/当前问答引用图片/);
  await expect(focusedImage).toBeFocused();
  expect(await focusedImage.evaluate((element) => getComputedStyle(element, "::before").content)).toBe('"问答引用"');
  await focusedImage.screenshot({ path: testInfo.outputPath("knowledge-qa-image-evidence-focus.png"), animations: "disabled" });
  await knowledgeDetail.getByRole("button", { name: "关闭知识文档" }).click();

  await input.fill("请解释巴洛克和声写作");
  await workspace.getByRole("button", { name: "发送知识库问题" }).click();
  await expect(workspace).toContainText("当前知识库没有检索到足以回答该问题的内容");
  expect(requests).toHaveLength(1);
  expect(await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

