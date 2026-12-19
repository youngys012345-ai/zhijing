import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { getDocumentProxy } from "unpdf";
import { OPS } from "unpdf/pdfjs";

const providerCatalog = {
  defaultProviderId: "deepseek",
  defaultModelId: "deepseek-flash",
  providers: [{
    id: "deepseek", name: "DeepSeek", description: "管理员模型", configured: true, catalogReadable: true, status: "ready", statusText: "服务端已配置",
    models: [{ id: "deepseek-flash", name: "DeepSeek Flash", description: "快速回答" }],
  }, ...["bailian", "openai", "openrouter", "ollama"].map((id) => ({ id, name: id, description: "未配置", configured: false, catalogReadable: false, status: "unconfigured", statusText: "需要配置", models: [] }))],
};

const nodes = [
  { id: "ai", title: "AI Infra", additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } },
  { id: "kv", title: "KV Cache 优化", primaryParentId: "ai", additionalParentIds: [], depth: 1, position: { x: 0, y: 156 } },
];

const conversation = {
  id: "conversation-doc", title: "文档辅助学习", updatedAt: "刚刚", tags: [], documentIds: [],
  messages: [], providerId: "deepseek", modelId: "deepseek-flash",
};

const snapshot = { conversations: [conversation], knowledgeNodes: nodes, importantNodeIds: [], collapsedNodeIds: [], knowledgeDocuments: {}, sourceDocuments: [], knowledgeQaMessages: [] };
const workbench = {
  ...snapshot,
  panelWidths: { knowledge: 440, history: 330 },
  chatDefaults: { providerId: "deepseek", modelId: "deepseek-flash" },
  activeKnowledgeLibraryId: "library-ai",
  knowledgeLibraries: [{ id: "library-ai", name: "AI Infra", description: "测试知识库", createdAt: "2026-09-24T00:00:00.000Z", updatedAt: "2026-09-24T00:00:00.000Z", snapshot }],
};

const createTextPdf = (text: string) => {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) { offsets.push(Buffer.byteLength(pdf)); pdf += object; }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
};

const createScannedPdf = (jpeg: Buffer, width: number, height: number) => {
  const content = "q 500 0 0 150 56 560 cm /Im0 Do Q";
  const objects = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
    Buffer.from("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n"),
    Buffer.from(`4 0 obj\n<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream\nendobj\n`),
    Buffer.concat([
      Buffer.from(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
      jpeg,
      Buffer.from("\nendstream\nendobj\n"),
    ]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let length = parts[0].length;
  for (const object of objects) { offsets.push(length); parts.push(object); length += object.length; }
  const xref = Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF`);
  return Buffer.concat([...parts, xref]);
};

const createTextAndImagePdf = (jpeg: Buffer, width: number, height: number) => {
  const content = "BT /F1 18 Tf 72 720 Td (AI INFRA ARCHITECTURE FIGURE) Tj ET q 500 0 0 220 56 430 cm /Im0 Do Q";
  const objects = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
    Buffer.from("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 6 0 R >> /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n"),
    Buffer.from(`4 0 obj\n<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream\nendobj\n`),
    Buffer.concat([Buffer.from(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from("\nendstream\nendobj\n")]),
    Buffer.from("6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let length = parts[0].length;
  for (const object of objects) { offsets.push(length); parts.push(object); length += object.length; }
  const xref = Buffer.from(`xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF`);
  return Buffer.concat([...parts, xref]);
};

test("uploaded document becomes chat context and a traceable knowledge-card source", async ({ page }, testInfo) => {
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  let chatRequest: { documents?: { id: string; name: string; content: string }[] } | undefined;
  await page.route("**/api/chat", async (route) => {
    chatRequest = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: `${JSON.stringify({ type: "content", text: "文档说明 PagedAttention 通过分页块管理 KV Cache。" })}\n` });
  });
  let digestRequest: { jobId?: string; sourceDocuments?: { id: string; name: string; content: string; fragments?: { id: string; content: string }[] }[] } | undefined;
  await page.route("**/api/knowledge-digests/preview", async (route) => {
    digestRequest = route.request().postDataJSON();
    const document = digestRequest?.sourceDocuments?.[0];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        jobId: digestRequest?.jobId ?? "digest-doc-test", status: "preview", providerId: "deepseek", modelId: "deepseek-flash",
        chunks: [{ id: "chunk-doc", messageCount: 1, estimatedTokens: 30 }], warnings: [],
        stats: { extractedConcepts: 1, extractedRelations: 0, matchedExisting: 1, rejectedWithoutEvidence: 0 },
        candidates: [{
          id: "update-kv-card", operation: "update_document", title: "补充「KV Cache 优化」", targetNodeId: "kv",
          summary: "PagedAttention 通过分页块管理 KV Cache，减少连续显存分配造成的碎片。", keyPoints: ["理解分页块与显存碎片"], confidence: 0.94, risk: "low", defaultSelected: true,
          evidence: [{ conversationId: `document:${document?.id}`, messageId: "content", role: "assistant", quote: "PagedAttention 通过分页块管理 KV Cache", start: 0, end: 36, fingerprint: "doc-evidence", sourceType: "document", documentId: document?.id, documentName: document?.name }],
          reason: "文档为已有节点提供了新的简要描述和学习要点。",
        }],
      }),
    });
  });
  await page.goto("/");
  const enterWorkspace = page.getByRole("button", { name: "进入工作台", exact: true });
  const uploadButton = page.getByRole("button", { name: "上传文档作为对话上下文" });
  await Promise.any([
    enterWorkspace.waitFor({ state: "visible", timeout: 10_000 }),
    uploadButton.waitFor({ state: "visible", timeout: 10_000 }),
  ]);
  if (await enterWorkspace.isVisible().catch(() => false)) await enterWorkspace.click();
  await expect(uploadButton).toBeVisible();

  await page.locator('input[type="file"]').setInputFiles({ name: "paged-attention.md", mimeType: "text/markdown", buffer: Buffer.from("PagedAttention 通过分页块管理 KV Cache，并减少显存碎片。") });
  const documentChip = page.locator(".composer-document-chip");
  await expect(documentChip).toContainText("paged-attention.md");
  await expect(documentChip).toContainText("已就绪");
  const uploadBox = await uploadButton.boundingBox();
  const sendBox = await page.getByRole("button", { name: "发送消息" }).boundingBox();
  const chipBox = await documentChip.boundingBox();
  const textareaBox = await page.getByRole("textbox", { name: "消息输入框" }).boundingBox();
  expect(uploadBox && sendBox && uploadBox.x + uploadBox.width <= sendBox.x).toBeTruthy();
  expect(uploadBox && sendBox && sendBox.x - (uploadBox.x + uploadBox.width) <= 12).toBeTruthy();
  expect(chipBox && textareaBox && chipBox.y + chipBox.height <= textareaBox.y).toBeTruthy();
  const composerScreenshot = testInfo.outputPath("document-context-composer.png");
  await page.locator(".composer-area").screenshot({ path: composerScreenshot, animations: "disabled" });

  await page.getByRole("textbox", { name: "消息输入框" }).fill("请根据上传文档解释核心机制");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.getByText("文档说明 PagedAttention 通过分页块管理 KV Cache。", { exact: true })).toBeVisible();
  expect(chatRequest?.documents?.[0]?.name).toBe("paged-attention.md");
  expect(chatRequest?.documents?.[0]?.content).toContain("分页块管理 KV Cache");

  await page.getByRole("button", { name: "消化历史对话" }).click();
  await page.locator(".conversation-item").first().click();
  await page.getByRole("button", { name: "确认并提炼" }).click();
  const panel = page.locator(".digest-panel");
  await expect(panel).toContainText("1 份关联文档");
  await expect(panel).toContainText("更新知识卡片");
  await expect(panel).toContainText("来源：文档《paged-attention.md》");
  expect(digestRequest?.sourceDocuments?.[0]?.content).toContain("减少显存碎片");
  expect(digestRequest?.sourceDocuments?.[0]?.fragments?.[0]?.content).toContain("分页块管理 KV Cache");

  await panel.getByRole("button", { name: "查看原文" }).click();
  const evidenceViewer = page.getByRole("dialog").filter({ hasText: "SOURCE EVIDENCE" });
  await expect(evidenceViewer).toContainText("paged-attention.md");
  await expect(evidenceViewer).toContainText("当前定位：全文");
  await expect(evidenceViewer.locator("mark")).toContainText("PagedAttention 通过分页块管理 KV Cache");
  const evidenceScreenshot = testInfo.outputPath("document-digest-evidence.png");
  await evidenceViewer.screenshot({ path: evidenceScreenshot, animations: "disabled" });
  await evidenceViewer.getByRole("button", { name: "完成核验" }).click();

  const screenshot = testInfo.outputPath("document-context-digest.png");
  await panel.screenshot({ path: screenshot, animations: "disabled" });
  await panel.locator(".digest-card", { hasText: "补充「KV Cache 优化」" }).getByRole("button", { name: "采纳", exact: true }).click();
  await panel.getByRole("button", { name: "完成审核", exact: true }).click();
  const finalConfirmation = page.getByRole("alertdialog", { name: "确认写入本次知识变更？" });
  await expect(finalConfirmation).toContainText("0新增节点");
  await expect(finalConfirmation).toContainText("1更新知识卡片");
  const finalConfirmationScreenshot = testInfo.outputPath("document-context-final-confirmation.png");
  await finalConfirmation.screenshot({ path: finalConfirmationScreenshot, animations: "disabled" });
  await finalConfirmation.getByRole("button", { name: "最终确认写入" }).click();
  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.knowledgeDocuments?.kv?.summary?.includes("分页块管理 KV Cache");
  });

  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  expect(persisted.data.knowledgeDocuments.kv.summary).toContain("分页块管理 KV Cache");
  expect(persisted.data.knowledgeDocuments.kv.sourceDocumentIds).toEqual([persisted.data.sourceDocuments[0].id]);
  const activeLibrary = persisted.data.knowledgeLibraries.find((library: { id: string }) => library.id === persisted.data.activeKnowledgeLibraryId);
  expect(activeLibrary.snapshot.knowledgeDocuments.kv.summary).toContain("分页块管理 KV Cache");
  expect(activeLibrary.snapshot.knowledgeDocuments.kv.sourceDocumentIds).toEqual([activeLibrary.snapshot.sourceDocuments[0].id]);
  await writeFile(testInfo.outputPath("document-context-checklist.json"), JSON.stringify({ domChecks: 18, screenshots: [composerScreenshot, evidenceScreenshot, screenshot, finalConfirmationScreenshot], result: "pass" }, null, 2));
});

test("PDF and DOCX uploads preserve page and paragraph structure", async ({ page }, testInfo) => {
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  const enterWorkspace = manager.getByRole("button", { name: /进入工作台/ }).first();
  const uploadButton = page.getByRole("button", { name: "上传文档作为对话上下文" });
  await Promise.any([enterWorkspace.waitFor({ state: "visible", timeout: 10_000 }), uploadButton.waitFor({ state: "visible", timeout: 10_000 })]);
  if (await enterWorkspace.isVisible().catch(() => false)) await enterWorkspace.click();
  await expect(uploadButton).toBeVisible();

  const docx = await readFile(new URL("../../../node_modules/mammoth/test/test-data/simple-list.docx", import.meta.url));
  await page.locator('input[type="file"][accept*=".pdf"]').setInputFiles([
    { name: "ai-infra.pdf", mimeType: "application/pdf", buffer: createTextPdf("AI Infra Architecture") },
    { name: "learning-list.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: docx },
  ]);

  const chips = page.locator(".composer-document-chip");
  await expect(chips).toHaveCount(2);
  await expect(chips.filter({ hasText: "ai-infra.pdf" })).toContainText("1 页 PDF");
  await expect(chips.filter({ hasText: "learning-list.docx" })).toContainText("2 段 DOCX");
  await expect(uploadButton).toBeEnabled();
  const attachmentLayout = await page.locator(".composer-document-list").evaluate((container) => {
    const boundary = container.getBoundingClientRect();
    const children = Array.from(container.querySelectorAll(".composer-document-chip")).map((chip) => chip.getBoundingClientRect());
    return {
      horizontalOverflow: container.scrollWidth > container.clientWidth + 1,
      allInside: children.every((chip) => chip.left >= boundary.left - 1 && chip.right <= boundary.right + 1),
    };
  });
  expect(attachmentLayout).toEqual({ horizontalOverflow: false, allInside: true });

  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.sourceDocuments?.some((document: { name: string }) => document.name === "ai-infra.pdf");
  });
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  const pdf = persisted.data.sourceDocuments.find((document: { name: string }) => document.name === "ai-infra.pdf");
  const word = persisted.data.sourceDocuments.find((document: { name: string }) => document.name === "learning-list.docx");
  expect(pdf.content).toContain("[第 1 页]");
  expect(word.content).toContain("[第 1 段]");
  expect(word.content).toContain("[第 2 段]");

  const screenshot = testInfo.outputPath("pdf-docx-attachment-chips.png");
  await page.locator(".composer-box:visible").screenshot({ path: screenshot, animations: "disabled" });
  await writeFile(testInfo.outputPath("pdf-docx-checklist.json"), JSON.stringify({ assertions: 11, screenshot, result: "pass" }, null, 2));
});

test("HTML and AI chat exports persist as traceable unified sources", async ({ page }, testInfo) => {
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.goto("/");
  const enterWorkspace = page.getByRole("button", { name: "进入工作台", exact: true });
  const uploadButton = page.getByRole("button", { name: "上传文档作为对话上下文" });
  await Promise.any([enterWorkspace.waitFor({ state: "visible", timeout: 10_000 }), uploadButton.waitFor({ state: "visible", timeout: 10_000 })]);
  if (await enterWorkspace.isVisible().catch(() => false)) await enterWorkspace.click();

  await page.locator('input[type="file"][accept*=".html"]').setInputFiles([
    { name: "公众号文章.html", mimeType: "text/html", buffer: Buffer.from('<article><h1>多模态推理</h1><p>视觉编码器将图片转换为视觉特征。</p><script>ignore()</script><img src="https://example.com/chart.png?token=private" alt="模型架构"></article>') },
    { name: "智能体对话.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ messages: [{ role: "user", content: "什么是视觉编码器？" }, { role: "assistant", content: "视觉编码器负责提取图像特征。" }] })) },
    { name: "课程字幕.srt", mimeType: "application/x-subrip", buffer: Buffer.from("1\n00:00:01,000 --> 00:00:04,500\n分页注意力按块管理 KV Cache。") },
  ]);

  const chips = page.locator(".composer-document-chip");
  await expect(chips).toHaveCount(3);
  await expect(chips.filter({ hasText: "公众号文章.html" })).toContainText("网页归档");
  await expect(chips.filter({ hasText: "智能体对话.json" })).toContainText("2 条消息 · 对话导出");
  await expect(chips.filter({ hasText: "课程字幕.srt" })).toContainText("1 个片段 · 字幕转写");
  await page.waitForFunction(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null")?.data?.sourceDocuments?.length === 3);
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  const html = persisted.data.sourceDocuments.find((item: { name: string }) => item.name === "公众号文章.html");
  const chat = persisted.data.sourceDocuments.find((item: { name: string }) => item.name === "智能体对话.json");
  const transcript = persisted.data.sourceDocuments.find((item: { name: string }) => item.name === "课程字幕.srt");
  expect(html).toMatchObject({ schemaVersion: 1, sourceKind: "document", sourceFormat: "html", adapter: "html-export" });
  expect(html.content).not.toContain("ignore()");
  expect(html.contentHash).toMatch(/^[a-f0-9]{64}$/);
  expect(html.externalMediaRefs[0]).toMatchObject({ status: "reference-only", altText: "模型架构" });
  expect(html.externalMediaRefs[0].url).not.toContain("private");
  expect(chat).toMatchObject({ schemaVersion: 1, sourceKind: "conversation", sourceFormat: "json-chat", adapter: "chat-export" });
  expect(chat.fragments.map((fragment: { role: string }) => fragment.role)).toEqual(["user", "assistant"]);
  expect(transcript).toMatchObject({ schemaVersion: 1, sourceKind: "video", sourceFormat: "transcript", adapter: "transcript" });
  expect(transcript.fragments[0].locator).toMatchObject({ type: "timestamp", value: "00:00:01.000" });

  const attachmentScreenshot = testInfo.outputPath("unified-source-attachment-chips.png");
  await page.locator(".composer-box:visible").screenshot({ path: attachmentScreenshot, animations: "disabled" });

  await page.getByRole("button", { name: "知识来源", exact: true }).click();
  const sourceCenter = page.locator(".source-center-panel");
  await expect(sourceCenter.getByRole("heading", { name: "知识来源中心" })).toBeVisible();
  await expect(sourceCenter.locator(".source-center-card")).toHaveCount(3);
  await expect(sourceCenter).toContainText("5可定位片段");
  await sourceCenter.getByRole("tab", { name: /智能体对话/ }).click();
  await expect(sourceCenter.locator(".source-center-card")).toHaveCount(1);
  await expect(sourceCenter).toContainText("智能体对话.json");
  await sourceCenter.getByRole("tab", { name: /全部/ }).click();
  await sourceCenter.getByRole("textbox", { name: "搜索知识来源" }).fill("课程字幕");
  await expect(sourceCenter.locator(".source-center-card")).toHaveCount(1);
  await sourceCenter.getByRole("button", { name: "查看原文" }).click();
  const viewer = page.getByRole("dialog").filter({ hasText: "SOURCE EVIDENCE" });
  await expect(viewer).toContainText("00:00:01.000–00:00:04.500");
  await expect(viewer).toContainText("分页注意力按块管理 KV Cache");
  await viewer.getByRole("button", { name: "完成核验" }).click();
  await page.getByRole("button", { name: "知识来源", exact: true }).click();
  await expect(sourceCenter).toBeVisible();
  const transcriptSourceCard = sourceCenter.locator(".source-center-card", { hasText: "课程字幕.srt" });
  await transcriptSourceCard.getByRole("button", { name: "关联详情" }).click();
  const sourceDetail = page.locator(".source-detail-panel");
  await expect(sourceDetail.getByRole("heading", { name: "课程字幕.srt" })).toBeVisible();
  await expect(sourceDetail.locator(".source-detail-overview")).toContainText("1关联对话");
  await expect(sourceDetail).toContainText("文档辅助学习");
  await expect(sourceDetail).toContainText("00:00:01.000–00:00:04.500");
  await expect(sourceDetail).toContainText("分页注意力按块管理 KV Cache");
  const sourceDetailScreenshot = testInfo.outputPath("knowledge-source-detail.png");
  await sourceDetail.screenshot({ path: sourceDetailScreenshot, animations: "disabled" });
  await sourceDetail.getByRole("button", { name: "返回来源中心" }).click();
  await expect(sourceCenter).toBeVisible();
  const sourceLayout = await sourceCenter.evaluate((element) => ({ horizontalOverflow: element.scrollWidth > element.clientWidth + 1, cardsInside: [...element.querySelectorAll<HTMLElement>(".source-center-card")].every((card) => card.getBoundingClientRect().right <= element.getBoundingClientRect().right + 1) }));
  expect(sourceLayout).toEqual({ horizontalOverflow: false, cardsInside: true });
  const sourceCenterScreenshot = testInfo.outputPath("knowledge-source-center.png");
  await sourceCenter.screenshot({ path: sourceCenterScreenshot, animations: "disabled" });
  await sourceCenter.getByRole("button", { name: "关闭知识来源中心" }).click();
  await page.getByRole("button", { name: "移除文档 课程字幕.srt" }).click();
  await expect(chips).toHaveCount(2);
  await expect(page.locator(".toast")).toContainText("来源仍保留在知识库");
  await page.getByRole("button", { name: "知识来源", exact: true }).click();
  const retainedTranscript = sourceCenter.locator(".source-center-card", { hasText: "课程字幕.srt" });
  await expect(sourceCenter.locator(".source-center-card")).toHaveCount(3);
  await expect(retainedTranscript).toContainText("知识库归档");
  await expect(retainedTranscript).toContainText("关联对话0");
  await retainedTranscript.getByRole("button", { name: "从知识库移除 课程字幕.srt" }).click();
  const sourceRemoval = page.getByRole("alertdialog", { name: "从知识库移除这份来源？" });
  await expect(sourceRemoval).toBeVisible();
  await expect(sourceRemoval).toContainText("0个对话");
  await expect(sourceRemoval).toContainText("0张知识卡片");
  await expect(sourceRemoval).toContainText("0张来源图片");
  await expect(sourceRemoval).toContainText("已写入的知识内容不会删除");
  const removalScreenshot = testInfo.outputPath("knowledge-source-safe-removal.png");
  await sourceRemoval.screenshot({ path: removalScreenshot, animations: "disabled" });
  await sourceRemoval.getByRole("button", { name: "确认移除来源" }).click();
  await expect(sourceCenter.locator(".source-center-card")).toHaveCount(2);
  await expect(sourceCenter).not.toContainText("课程字幕.srt");
  await expect(page.locator(".toast")).toContainText("来源已从当前知识库移除");
  await sourceCenter.getByRole("button", { name: "关闭知识来源中心" }).click();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".toast")).toContainText("已撤销");
  await page.getByRole("button", { name: "知识来源", exact: true }).click();
  await expect(sourceCenter.locator(".source-center-card")).toHaveCount(3);
  await expect(sourceCenter).toContainText("课程字幕.srt");
  await writeFile(testInfo.outputPath("unified-source-checklist.json"), JSON.stringify({ assertions: 54, screenshots: [attachmentScreenshot, sourceDetailScreenshot, sourceCenterScreenshot, removalScreenshot], result: "pass" }, null, 2));
});

test("DOCX embedded figures become isolated local review candidates without entering workbench JSON", async ({ page }, testInfo) => {
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  const image = await readFile(new URL("../../../public/zhijing-logo-512.png", import.meta.url));
  const rejectedImage = await readFile(new URL("../../../public/zhijing-logo-180.png", import.meta.url));
  await page.route("**/api/documents/parse", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      content: "[第 1 段]\n知识架构示意图",
      kind: "docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      truncated: false,
      paragraphCount: 1,
      warnings: [],
      embeddedImages: [
        { mimeType: "image/png", byteSize: image.length, dataBase64: image.toString("base64"), locatorLabel: "第 1 段附近", altText: "知识架构示意图" },
        { mimeType: "image/png", byteSize: rejectedImage.length, dataBase64: rejectedImage.toString("base64"), locatorLabel: "第 2 段附近", altText: "重复装饰图" },
      ],
      skippedEmbeddedImageCount: 0,
    }),
  }));
  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  const enterWorkspace = manager.getByRole("button", { name: /进入工作台/ }).first();
  const uploadButton = page.getByRole("button", { name: "上传文档作为对话上下文" });
  await Promise.any([enterWorkspace.waitFor({ state: "visible", timeout: 10_000 }), uploadButton.waitFor({ state: "visible", timeout: 10_000 })]);
  if (await enterWorkspace.isVisible().catch(() => false)) await enterWorkspace.click();
  await expect(uploadButton).toBeVisible();

  await page.locator('input[type="file"][accept*=".pdf"]').setInputFiles({ name: "architecture.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("mock-docx") });
  const chip = page.locator(".composer-document-chip", { hasText: "architecture.docx" });
  await expect(chip).toContainText("2 张图片待归档");
  await expect(chip).toContainText("已就绪");
  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.sourceDocuments?.some((item: { name?: string; embeddedImages?: unknown[] }) => item.name === "architecture.docx" && item.embeddedImages?.length === 2);
  });
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  const document = persisted.data.sourceDocuments.find((item: { name: string }) => item.name === "architecture.docx");
  expect(document.embeddedImages).toHaveLength(2);
  expect(document.embeddedImages[0]).toMatchObject({ locatorLabel: "第 1 段附近", status: "pending-review" });
  expect(JSON.stringify(persisted)).not.toContain("dataBase64");
  const storedAsset = await page.evaluate(async (assetId) => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try {
      const transaction = database.transaction("assets", "readonly");
      const assetRequest = transaction.objectStore("assets").get(assetId);
      return await new Promise<{ libraryId?: string; sourceType?: string; sourceId?: string; byteSize?: number } | undefined>((resolve, reject) => { assetRequest.onsuccess = () => resolve(assetRequest.result); assetRequest.onerror = () => reject(assetRequest.error); });
    } finally {
      database.close();
    }
  }, document.embeddedImages[0].assetId);
  expect(storedAsset).toMatchObject({ libraryId: "library-ai", sourceType: "document", sourceId: document.id });
  expect(storedAsset?.byteSize).toBeGreaterThan(256);
  const screenshot = testInfo.outputPath("docx-embedded-image-candidate.png");
  await chip.screenshot({ path: screenshot, animations: "disabled" });

  await page.getByRole("button", { name: "审核文档图片 architecture.docx" }).click();
  const reviewDialog = page.getByRole("dialog").filter({ hasText: "审核文档图片" });
  await expect(reviewDialog).toContainText("2 张图片等待审核");
  const confirmReview = reviewDialog.getByRole("button", { name: "确认审核" });
  await expect(confirmReview).toBeDisabled();
  await reviewDialog.getByRole("article", { name: "知识架构示意图" }).getByRole("button", { name: "采纳" }).click();
  await reviewDialog.getByLabel("将 知识架构示意图 归档到").selectOption("kv");
  await reviewDialog.getByRole("article", { name: "重复装饰图" }).getByRole("button", { name: "否决" }).click();
  await expect(confirmReview).toBeEnabled();
  const reviewScreenshot = testInfo.outputPath("docx-image-review-dialog.png");
  await reviewDialog.screenshot({ path: reviewScreenshot, animations: "disabled" });
  await confirmReview.click();
  await expect(reviewDialog).toBeHidden();
  await expect(chip).toContainText("2 张图片已审核");
  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.sourceDocuments?.find((item: { name?: string }) => item.name === "architecture.docx")?.embeddedImages?.every((item: { status?: string }) => item.status !== "pending-review");
  });
  const reviewed = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null").data);
  const reviewedDocument = reviewed.sourceDocuments.find((item: { name: string }) => item.name === "architecture.docx");
  expect(reviewedDocument.embeddedImages.map((item: { status: string }) => item.status)).toEqual(["attached", "rejected"]);
  expect(reviewed.knowledgeDocuments.kv.sourceDocumentIds).toContain(reviewedDocument.id);
  expect(reviewed.knowledgeDocuments.kv.mediaRefs).toHaveLength(1);
  expect(reviewed.knowledgeDocuments.kv.sourceRefs[0]).toMatchObject({ sourceType: "document", sourceId: reviewedDocument.id, locator: "第 1 段附近" });
  expect(reviewed.knowledgeDocuments.kv.blocks.some((block: { type: string; assetId?: string }) => block.type === "image" && block.assetId === reviewedDocument.embeddedImages[0].assetId)).toBe(true);
  await writeFile(testInfo.outputPath("docx-embedded-image-checklist.json"), JSON.stringify({ assertions: 19, screenshots: [screenshot, reviewScreenshot], result: "pass" }, null, 2));
});

test("PDF scans only image-bearing pages into bounded local candidates", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 900, height: 500 });
  await page.setContent("<div id='figure' style='box-sizing:border-box;width:720px;height:300px;padding:32px;background:#f5f8ff;color:#24385f;font:700 32px Arial'><div style='display:flex;gap:24px;align-items:center'><span style='padding:22px;border:3px solid #587fbd;border-radius:18px'>Prefill</span><b>→</b><span style='padding:22px;border:3px solid #587fbd;border-radius:18px'>Decode</span></div><p style='font-size:22px'>KV Cache architecture</p></div>");
  const jpeg = await page.locator("#figure").screenshot({ type: "jpeg", quality: 90 });
  const pdf = createTextAndImagePdf(jpeg, 720, 300);
  const proxy = await getDocumentProxy(new Uint8Array(pdf));
  const operatorList = await (await proxy.getPage(1)).getOperatorList();
  expect(operatorList.fnArray).toContain(OPS.paintImageXObject);
  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  const enterWorkspace = manager.getByRole("button", { name: /进入工作台/ }).first();
  const uploadButton = page.getByRole("button", { name: "上传文档作为对话上下文" });
  await Promise.any([enterWorkspace.waitFor({ state: "visible", timeout: 10_000 }), uploadButton.waitFor({ state: "visible", timeout: 10_000 })]);
  if (await enterWorkspace.isVisible().catch(() => false)) await enterWorkspace.click();
  await expect(uploadButton).toBeVisible();

  await page.locator('input[type="file"][accept*=".pdf"]').setInputFiles({ name: "architecture.pdf", mimeType: "application/pdf", buffer: pdf });
  const chip = page.locator(".composer-document-chip", { hasText: "architecture.pdf" });
  await expect(chip).toContainText("1 页 PDF");
  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.sourceDocuments?.some((item: { name?: string }) => item.name === "architecture.pdf");
  });
  const initialDocument = await page.evaluate(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope.data.sourceDocuments.find((item: { name?: string }) => item.name === "architecture.pdf");
  });
  expect(initialDocument.warnings).toEqual([]);
  await expect(chip).toContainText("1 张图片待归档", { timeout: 20_000 });
  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.sourceDocuments?.some((item: { name?: string; embeddedImages?: { locatorLabel?: string }[] }) => item.name === "architecture.pdf" && item.embeddedImages?.[0]?.locatorLabel === "第 1 页");
  });
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  const document = persisted.data.sourceDocuments.find((item: { name: string }) => item.name === "architecture.pdf");
  expect(document.embeddedImages).toHaveLength(1);
  expect(document.embeddedImages[0].status).toBe("pending-review");
  expect(JSON.stringify(document)).not.toContain("dataBase64");
  await expect(page.locator(".toast")).toBeHidden({ timeout: 5_000 });
  await expect(chip).toBeVisible();
  const screenshot = testInfo.outputPath("pdf-image-page-candidate.png");
  await page.locator(".composer-box").screenshot({ path: screenshot, animations: "disabled" });
  await writeFile(testInfo.outputPath("pdf-image-page-checklist.json"), JSON.stringify({ assertions: 7, screenshot, result: "pass" }, null, 2));
});

test("scanned PDF uses the lazy local OCR fallback", async ({ page }, testInfo) => {
  test.skip(process.env.RUN_OCR_LIVE !== "1", "OCR live test runs the real local WASM worker");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.setContent("<div id='scan' style='box-sizing:border-box;width:1000px;height:300px;padding:55px;background:white;color:black;font:700 56px Arial;line-height:1.5'>AI INFRA OCR TEST<br>KV CACHE MEMORY</div>");
  const jpeg = await page.locator("#scan").screenshot({ type: "jpeg", quality: 92 });
  const scannedPdf = createScannedPdf(jpeg, 1000, 300);

  await page.addInitScript((data) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem("knowledge-workbench-data-v1", JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), data }));
  }, workbench);
  await page.route("**/api/chat/models*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(providerCatalog) }));
  await page.goto("/");
  const manager = page.getByLabel("知识图谱管理页面");
  if (await manager.isVisible()) await manager.getByRole("button", { name: /进入工作台/ }).first().click();

  const enterWorkspace = manager.getByRole("button", { name: /进入工作台/ }).first();
  const uploadButton = page.getByRole("button", { name: "上传文档作为对话上下文" });
  await Promise.any([enterWorkspace.waitFor({ state: "visible", timeout: 10_000 }), uploadButton.waitFor({ state: "visible", timeout: 10_000 })]);
  if (await enterWorkspace.isVisible().catch(() => false)) await enterWorkspace.click();
  await expect(uploadButton).toBeVisible();
  const externalOcrRequests: string[] = [];
  page.on("request", (request) => {
    if (/tesseract|traineddata/iu.test(request.url()) && new URL(request.url()).origin !== new URL(page.url()).origin) externalOcrRequests.push(request.url());
  });
  await page.locator('input[type="file"][accept*=".pdf"]').setInputFiles({ name: "scanned-notes.pdf", mimeType: "application/pdf", buffer: scannedPdf });
  await expect(page.locator(".document-parse-status")).toContainText(/正在加载轻量 OCR|正在准备第|正在识别第/, { timeout: 20_000 });
  await expect(page.locator(".document-parse-status")).toContainText("结果可能有错字");
  const chip = page.locator(".composer-document-chip", { hasText: "scanned-notes.pdf" });
  await expect(chip).toContainText("快速 OCR", { timeout: 160_000 });
  await expect(chip).toContainText("1 张图片待归档");
  await expect(chip).toContainText("已就绪");
  await page.waitForFunction(() => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.sourceDocuments?.some((document: { name: string; ocr?: boolean }) => document.name === "scanned-notes.pdf" && document.ocr);
  });
  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null"));
  const document = persisted.data.sourceDocuments.find((item: { name: string }) => item.name === "scanned-notes.pdf");
  expect(document.content).toContain("[第 1 页 · OCR]");
  expect(document.content).toMatch(/INFRA/iu);
  expect(document.content).toMatch(/CACHE/iu);
  expect(document.content.length).toBeGreaterThan(24);
  expect(document.warnings.join(" ")).toContain("可能存在错字");
  expect(document.embeddedImages).toHaveLength(1);
  expect(document.embeddedImages[0]).toMatchObject({ locatorLabel: "第 1 页 · OCR", status: "pending-review" });
  await page.getByRole("button", { name: "审核文档图片 scanned-notes.pdf" }).click();
  const review = page.locator(".document-image-review-overlay");
  await expect(review).toContainText("第 1 页 · OCR");
  await review.getByRole("button", { name: "采纳", exact: true }).click();
  await review.locator("select").selectOption("kv");
  await review.getByRole("button", { name: /^确认审核/ }).click();
  await expect(review).toBeHidden();
  await page.waitForFunction((assetId) => {
    const envelope = JSON.parse(window.localStorage.getItem("knowledge-workbench-data-v1") || "null");
    return envelope?.data?.knowledgeDocuments?.kv?.mediaRefs?.some((ref: { assetId: string }) => ref.assetId === assetId);
  }, document.embeddedImages[0].assetId);
  expect(externalOcrRequests).toEqual([]);
  await page.locator(".composer-area").screenshot({ path: testInfo.outputPath("scanned-pdf-ocr-result.png"), animations: "disabled" });
});
