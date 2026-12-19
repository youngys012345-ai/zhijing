import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { openPresetWorkspace } from "../helpers/workspace";

const onePixelPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

test("knowledge cards accept isolated image assets and keep the media layout readable", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const analysisStages: string[] = [];
  await page.route("**/api/chat/models", async (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
    defaultProviderId: "deepseek",
    defaultModelId: "deepseek-flash",
    providers: [{ id: "deepseek", name: "DeepSeek", description: "视觉测试", configured: true, status: "ready", statusText: "服务端已配置", models: [{ id: "deepseek-flash", name: "DeepSeek V4.1 Flash", description: "支持图片理解", inputModalities: ["text", "image"], vision: { maximumImageBytes: 8388608, detailLevels: ["low", "high", "auto"] } }] }],
  }) }));
  await page.route("**/api/knowledge-assets/analyze", async (route) => {
    const request = route.request().postDataJSON() as { stage: string; consent: boolean; candidateNodes: { id: string }[] };
    analysisStages.push(request.stage);
    expect(request.consent).toBe(true);
    expect(request.candidateNodes.length).toBeGreaterThan(0);
    const common = { useful: true, relevanceScore: .91, imageType: "diagram", caption: "分页注意力块表", altText: "逻辑块映射到物理 KV Cache 块", summary: "图中展示分页注意力的块表映射。", suggestedNodes: [{ nodeId: "kv", confidence: .94, reason: "直接解释 KV Cache 分页" }, { nodeId: "inference", confidence: .88, reason: "图示属于推理服务的缓存管理机制" }], warnings: [] };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ analysis: request.stage === "screen" ? { ...common, stage: "screen", ocrText: "", visualFacts: [], entities: [], relations: [] } : request.stage === "relate" ? { ...common, stage: "relate", ocrText: "", visualFacts: [], entities: [], relations: [{ source: "逻辑块", target: "物理块", type: "maps_to", evidence: "明确箭头" }], suggestedNodes: [] } : { ...common, stage: "analyze", ocrText: "logical block → physical block", visualFacts: ["图中存在明确映射箭头"], entities: [{ name: "块表", type: "component", evidence: "图中标注" }], relations: [] }, providerId: "deepseek", modelId: "deepseek-flash" }) });
  });
  await openPresetWorkspace(page);
  const tree = page.getByRole("complementary", { name: "知识树" });
  await tree.getByRole("tab", { name: "图谱" }).click();
  await tree.getByRole("button", { name: "进入全屏编辑知识图谱" }).click();
  await page.getByRole("searchbox", { name: "搜索知识图谱节点" }).last().fill("KV Cache 优化");
  await page.getByRole("listbox", { name: "知识节点搜索结果" }).getByRole("option", { name: /KV Cache 优化/ }).click();
  await page.locator(".graph-node-editor.open").getByRole("button", { name: "查看知识点详情" }).click();

  const panel = page.locator(".knowledge-document-panel");
  await expect(panel.getByRole("button", { name: "添加图片" })).toBeVisible();
  await panel.locator('input[type="file"]').setInputFiles({ name: "paged-attention-diagram.png", mimeType: "image/png", buffer: onePixelPng });
  await expect(panel.getByRole("status")).toContainText("已加入 1 张图片");
  const media = panel.locator(".knowledge-card-media");
  await expect(media.getByRole("img", { name: "paged-attention-diagram.png" })).toBeVisible();
  await expect(media).toContainText("paged-attention-diagram");
  await expect(panel.locator(".detail-source-state")).toContainText("1 张图片");
  await media.getByRole("button", { name: "编辑图片说明 paged-attention-diagram" }).click();
  await media.getByLabel("图片说明").fill("PagedAttention 块表结构");
  await media.getByLabel("替代文本").fill("逻辑块到物理 KV Cache 块的映射图");
  await media.getByRole("button", { name: "完成" }).click();
  await expect(media).toContainText("PagedAttention 块表结构");
  await expect(media.getByRole("img", { name: "逻辑块到物理 KV Cache 块的映射图" })).toBeVisible();
  await media.getByRole("button", { name: "AI 分析图片 PagedAttention 块表结构" }).click();
  const consent = page.getByRole("alertdialog", { name: "允许发送图片给 DeepSeek？" });
  await expect(consent).toContainText("不会发送其他知识库或历史对话");
  await consent.getByRole("button", { name: "允许并分析" }).click();
  await expect(media.locator(".knowledge-media-analysis.ready")).toContainText("分页注意力块表");
  await expect(media.locator(".knowledge-media-analysis.ready")).toContainText("建议关联：KV Cache 优化");
  await expect(media.locator(".knowledge-media-analysis.ready")).toContainText("尚未写入知识卡片或图谱");
  expect(analysisStages).toEqual(["screen", "analyze", "relate"]);
  await media.getByRole("button", { name: "审核写入建议" }).click();
  const review = page.getByRole("alertdialog", { name: "审核图片知识建议" });
  await expect(review).toContainText("推理服务");
  await expect(review).toContainText("补充视觉摘要");
  await expect(review).toContainText("补充图片可见事实");
  await expect(review).toContainText("保存 OCR 原文");
  await expect(review.getByRole("button", { name: "确认写入 0 项" })).toBeDisabled();
  const reviewScreenshot = testInfo.outputPath("knowledge-card-image-review.png");
  await review.locator(":scope > section").screenshot({ path: reviewScreenshot, animations: "disabled" });
  await review.getByRole("checkbox", { name: "补充视觉摘要" }).check();
  await review.getByLabel("编辑补充视觉摘要").fill("人工确认：分页注意力通过块表维护逻辑块到物理 KV Cache 块的映射。");
  await review.getByRole("checkbox", { name: "挂载到「推理服务」" }).check();
  await review.getByRole("button", { name: "确认写入 2 项" }).click();
  await expect(media).toContainText("已确认写入 2 项知识内容");
  await expect(panel).toContainText("人工确认：分页注意力通过块表维护逻辑块到物理 KV Cache 块的映射。");
  const analysisScreenshot = testInfo.outputPath("knowledge-card-image-analysis.png");
  await media.screenshot({ path: analysisScreenshot, animations: "disabled" });

  const layout = await panel.evaluate((element) => {
    const lead = element.querySelector<HTMLElement>(".document-lead")!;
    const grid = element.querySelector<HTMLElement>(".knowledge-card-media-grid")!;
    const image = element.querySelector<HTMLElement>(".knowledge-card-media img")!;
    const panelRect = element.getBoundingClientRect();
    const leadRect = lead.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    return {
      leadDisplay: getComputedStyle(lead).display,
      gridColumns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
      imageInsidePanel: imageRect.left >= panelRect.left && imageRect.right <= panelRect.right,
      uploadInsideLead: lead.querySelector("button")!.getBoundingClientRect().right <= leadRect.right,
      horizontalOverflow: element.scrollWidth > element.clientWidth + 1,
    };
  });
  expect(layout).toEqual({ leadDisplay: "flex", gridColumns: 2, imageInsidePanel: true, uploadInsideLead: true, horizontalOverflow: false });

  const indexedAssets = await page.evaluate(async () => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("assets", "readonly");
    const allRequest = transaction.objectStore("assets").getAll();
    const assets = await new Promise<{ accountId: string; libraryId: string; originalName: string; width: number; height: number; thumbnail: Blob }[]>((resolve, reject) => {
      allRequest.onsuccess = () => resolve(allRequest.result);
      allRequest.onerror = () => reject(allRequest.error);
    });
    database.close();
    return assets.map(({ accountId, libraryId, originalName, width, height, thumbnail }) => ({ accountId, libraryId, originalName, width, height, thumbnailBytes: thumbnail?.size ?? 0 }));
  });
  expect(indexedAssets).toEqual(expect.arrayContaining([expect.objectContaining({ originalName: "paged-attention-diagram.png" })]));
  expect(indexedAssets[0]?.accountId).toBeTruthy();
  expect(indexedAssets[0]?.libraryId).toBeTruthy();
  expect(indexedAssets[0]?.width).toBe(1);
  expect(indexedAssets[0]?.height).toBe(1);
  expect(indexedAssets[0]?.thumbnailBytes).toBeGreaterThan(0);

  await page.getByRole("button", { name: "关闭知识文档" }).click();
  await page.getByRole("button", { name: "退出知识图谱全屏" }).click();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /导出当前账户全部数据/ }).click();
  const download = await downloadPromise;
  const backup = await readFile(await download.path());
  const backupPayload = JSON.parse(backup.toString("utf8")) as { version: number; mediaAssets: unknown[]; summary: { mediaAssets: number } };
  expect(backupPayload.version).toBe(4);
  expect(backupPayload.mediaAssets).toHaveLength(1);
  expect(backupPayload.summary.mediaAssets).toBe(1);

  await page.evaluate(async () => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("assets", "readwrite");
    transaction.objectStore("assets").clear();
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
  await page.locator('.data-actions input[type="file"]').setInputFiles({ name: "media-backup-v4.json", mimeType: "application/json", buffer: backup });
  await expect(page.locator(".toast")).toContainText("1 张图片");

  const restoredTree = page.getByRole("complementary", { name: "知识树" });
  await restoredTree.getByRole("tab", { name: "图谱" }).click();
  await restoredTree.getByRole("button", { name: "进入全屏编辑知识图谱" }).click();
  await page.getByRole("searchbox", { name: "搜索知识图谱节点" }).last().fill("KV Cache 优化");
  await page.getByRole("listbox", { name: "知识节点搜索结果" }).getByRole("option", { name: /KV Cache 优化/ }).click();
  await page.locator(".graph-node-editor.open").getByRole("button", { name: "查看知识点详情" }).click();
  const restoredPanel = page.locator(".knowledge-document-panel");
  await expect(restoredPanel.getByRole("img", { name: "逻辑块到物理 KV Cache 块的映射图" })).toBeVisible();
  await expect(restoredPanel.locator(".detail-source-state")).toContainText("1 张图片");

  const retentionProbe = await readFile(new URL("../../../public/zhijing-logo-180.png", import.meta.url));
  await restoredPanel.locator('input[type="file"]').setInputFiles({ name: "retention-probe.png", mimeType: "image/png", buffer: retentionProbe });
  await expect(restoredPanel.getByRole("img", { name: "retention-probe.png" })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await restoredPanel.getByRole("button", { name: "移除图片 retention-probe" }).click();
  await expect(restoredPanel.locator(".detail-source-state")).toContainText("1 张图片");
  await expect.poll(async () => page.evaluate(async () => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const transaction = database.transaction("assets", "readonly");
    const all = transaction.objectStore("assets").getAll();
    const rows = await new Promise<{ originalName: string; orphanedAt?: string }[]>((resolve, reject) => { all.onsuccess = () => resolve(all.result); all.onerror = () => reject(all.error); });
    database.close();
    return Boolean(rows.find((row) => row.originalName === "retention-probe.png")?.orphanedAt);
  })).toBe(true);

  await page.getByRole("button", { name: "关闭知识文档" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "撤销上一步" }).click();
  await page.getByRole("searchbox", { name: "搜索知识图谱节点" }).last().fill("KV Cache 优化");
  await page.getByRole("listbox", { name: "知识节点搜索结果" }).getByRole("option", { name: /KV Cache 优化/ }).click();
  await page.locator(".graph-node-editor.open").getByRole("button", { name: "查看知识点详情" }).click();
  await expect(restoredPanel.getByRole("img", { name: "retention-probe.png" })).toBeVisible();
  await expect.poll(async () => page.evaluate(async () => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const transaction = database.transaction("assets", "readonly");
    const all = transaction.objectStore("assets").getAll();
    const rows = await new Promise<{ originalName: string; orphanedAt?: string }[]>((resolve, reject) => { all.onsuccess = () => resolve(all.result); all.onerror = () => reject(all.error); });
    database.close();
    return rows.find((row) => row.originalName === "retention-probe.png")?.orphanedAt ?? null;
  })).toBeNull();

  const screenshot = testInfo.outputPath("knowledge-card-media.png");
  await restoredPanel.locator(".knowledge-document-article").screenshot({ path: screenshot, animations: "disabled" });

  await page.evaluate(async () => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const transaction = database.transaction("assets", "readwrite");
    const store = transaction.objectStore("assets");
    const all = store.getAll();
    const records = await new Promise<Record<string, unknown>[]>((resolve, reject) => { all.onsuccess = () => resolve(all.result); all.onerror = () => reject(all.error); });
    const template = records[0];
    if (!template) throw new Error("MEDIA_FIXTURE_MISSING");
    store.add({
      ...template,
      id: "expired-retention-probe",
      contentHash: "f".repeat(64),
      originalName: "expired-retention-probe.png",
      sourceType: undefined,
      sourceId: undefined,
      orphanedAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    });
    await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); });
    database.close();
  });
  await page.getByRole("button", { name: "关闭知识文档" }).click();
  await page.getByRole("button", { name: "退出知识图谱全屏" }).click();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "数据管理" }).click();
  const mediaStorage = page.getByRole("region", { name: "图片存储管理" });
  await expect(mediaStorage).toContainText("2正在引用");
  await expect(mediaStorage).toContainText("1可安全清理");
  await mediaStorage.getByRole("button", { name: "清理 1 张" }).click();
  const cleanupConfirmation = page.getByRole("alertdialog", { name: "清理 1 张无引用图片？" });
  await expect(cleanupConfirmation).toContainText("超过 30 天恢复保护期");
  await expect(cleanupConfirmation).toContainText("正在使用、保护期内以及其他知识库的图片不会受影响");
  const cleanupScreenshot = testInfo.outputPath("media-retention-cleanup.png");
  await cleanupConfirmation.screenshot({ path: cleanupScreenshot, animations: "disabled" });
  await cleanupConfirmation.getByRole("button", { name: "确认清理原图" }).click();
  await expect(page.locator(".toast")).toContainText("已清理 1 张");
  await expect(mediaStorage).toContainText("0可安全清理");
  const remainingNames = await page.evaluate(async () => {
    const request = indexedDB.open("zhijing-media-assets");
    const database = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const transaction = database.transaction("assets", "readonly");
    const all = transaction.objectStore("assets").getAll();
    const rows = await new Promise<{ originalName: string }[]>((resolve, reject) => { all.onsuccess = () => resolve(all.result); all.onerror = () => reject(all.error); });
    database.close();
    return rows.map((row) => row.originalName);
  });
  expect(remainingNames).toContain("paged-attention-diagram.png");
  expect(remainingNames).toContain("retention-probe.png");
  expect(remainingNames).not.toContain("expired-retention-probe.png");
  const storageScreenshot = testInfo.outputPath("media-storage-health.png");
  await mediaStorage.screenshot({ path: storageScreenshot, animations: "disabled" });
  await writeFile(testInfo.outputPath("knowledge-card-media-checklist.json"), JSON.stringify({ domChecks: 61, screenshots: [reviewScreenshot, analysisScreenshot, screenshot, cleanupScreenshot, storageScreenshot], result: "pass" }, null, 2));
});
