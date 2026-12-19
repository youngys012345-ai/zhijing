import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { awaitOcrOperation, LIGHTWEIGHT_OCR_IMAGE_CANDIDATE_LIMIT, LIGHTWEIGHT_OCR_PAGE_LIMIT, planLightweightOcr } from "../app/lib/browser-document-ocr.ts";
import { PDF_IMAGE_CANDIDATE_LIMIT, PDF_IMAGE_SCAN_PAGE_LIMIT, planPdfImageCandidates } from "../app/lib/browser-pdf-image-candidates.ts";
import { documentEvidenceLocator, parseDocumentEvidenceSegments } from "../app/lib/document-evidence.ts";
import { classifyDocumentImage } from "../app/lib/document-image-policy.ts";
import { DocumentParseError, inspectDocxArchive, parseSourceDocument } from "../app/lib/document-parser.ts";

test("OCR cancellation settles even when a terminated worker never responds", async () => {
  const controller = new AbortController();
  const pending = awaitOcrOperation(new Promise<never>(() => undefined), controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(await awaitOcrOperation(Promise.resolve("recognized"), new AbortController().signal), "recognized");
});

const createTextPdf = (text: string) => {
  const stream = `BT /F1 18 Tf 72 720 Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
};

test("PDF is extracted page by page with a stable source marker", async () => {
  const parsed = await parseSourceDocument(new File([createTextPdf("AI Infra Notes")], "notes.pdf", { type: "application/pdf" }));
  assert.equal(parsed.kind, "pdf");
  assert.equal(parsed.pageCount, 1);
  assert.match(parsed.content, /^\[第 1 页\]/);
  assert.match(parsed.content, /AI Infra Notes/);
});

test("DOCX is extracted into numbered paragraphs", async () => {
  const fixture = await readFile(new URL("../node_modules/mammoth/test/test-data/simple-list.docx", import.meta.url));
  const parsed = await parseSourceDocument(new File([fixture], "list.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
  assert.equal(parsed.kind, "docx");
  assert.equal(parsed.paragraphCount, 2);
  assert.match(parsed.content, /\[第 1 段\]\nApple/);
  assert.match(parsed.content, /\[第 2 段\]\nBanana/);
});

test("DOCX embedded images retain a nearby paragraph locator before browser filtering", async () => {
  const fixture = await readFile(new URL("../node_modules/mammoth/test/test-data/tiny-picture.docx", import.meta.url));
  const parsed = await parseSourceDocument(new File([fixture], "picture.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
  assert.equal(parsed.embeddedImages?.length, 1);
  assert.equal(parsed.embeddedImages?.[0].mimeType, "image/png");
  assert.equal(parsed.embeddedImages?.[0].locatorLabel, "第 1 段附近");
  assert.ok((parsed.embeddedImages?.[0].dataBase64.length ?? 0) > 20);
});

test("document image policy rejects decoration-sized assets but keeps reviewable figures", () => {
  assert.deepEqual(classifyDocumentImage({ width: 10, height: 10, byteSize: 1024 }), { keep: false, reason: "tiny-dimensions" });
  assert.deepEqual(classifyDocumentImage({ width: 640, height: 360, byteSize: 180 }), { keep: false, reason: "tiny-payload" });
  assert.deepEqual(classifyDocumentImage({ width: 1280, height: 720, byteSize: 120_000 }), { keep: true });
});

test("empty and unsupported documents fail with actionable error codes", async () => {
  await assert.rejects(
    () => parseSourceDocument(new File([], "empty.txt", { type: "text/plain" })),
    (error: unknown) => error instanceof DocumentParseError && error.code === "DOCUMENT_EMPTY",
  );
  await assert.rejects(
    () => parseSourceDocument(new File(["binary"], "archive.zip", { type: "application/zip" })),
    (error: unknown) => error instanceof DocumentParseError && error.code === "DOCUMENT_TYPE_UNSUPPORTED",
  );
});

test("Markdown import preserves heading paths and stable fragment locators", async () => {
  const parsed = await parseSourceDocument(new File([
    "# 推理服务\n\nPagedAttention 管理 KV Cache。\n\n## 部署\n\n- 连续批处理\n- 张量并行",
  ], "notes.md", { type: "text/markdown" }));
  assert.equal(parsed.kind, "markdown");
  assert.equal(parsed.sourceFormat, "markdown");
  assert.equal(parsed.adapter, "markdown");
  assert.equal(parsed.schemaVersion, 1);
  assert.match(parsed.contentHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(parsed.fragments.find((fragment) => fragment.content === "连续批处理")?.headingPath, ["推理服务", "部署"]);
  assert.equal(parsed.fragments.find((fragment) => fragment.content === "张量并行")?.kind, "list-item");
});

test("agent Markdown exports become conversation fragments only when both roles are present", async () => {
  const parsed = await parseSourceDocument(new File([
    "## User\n什么是分页注意力？\n\n## Assistant\n分页注意力按块管理 KV Cache。\n\n**用户：** 它解决什么问题？\n\n**助手：** 它减少显存碎片。",
  ], "agent-chat.md", { type: "text/markdown" }));
  assert.equal(parsed.kind, "chat-export");
  assert.equal(parsed.sourceFormat, "markdown-chat");
  assert.equal(parsed.sourceKind, "conversation");
  assert.deepEqual(parsed.fragments.map((fragment) => fragment.role), ["user", "assistant", "user", "assistant"]);
});

test("HTML export removes executable content and keeps external images as review-only references", async () => {
  const parsed = await parseSourceDocument(new File([`<!doctype html><html><head><title>导出文章</title><style>.x{display:none}</style><script>steal()</script></head><body><h1>视觉推理</h1><p>图像编码器提取视觉特征。</p><img src="https://user:pass@example.com/figure.png?token=private&size=large#part" alt="架构图"></body></html>`], "article.html", { type: "text/html" }));
  assert.equal(parsed.kind, "html");
  assert.equal(parsed.adapter, "html-export");
  assert.doesNotMatch(parsed.content, /steal|display:none/);
  assert.match(parsed.content, /图像编码器提取视觉特征/);
  assert.equal(parsed.externalMediaRefs?.length, 1);
  assert.equal(parsed.externalMediaRefs?.[0].status, "reference-only");
  assert.doesNotMatch(parsed.externalMediaRefs?.[0].url ?? "", /user:pass|private|#part/);
  assert.match(parsed.externalMediaRefs?.[0].url ?? "", /token=%5Bredacted%5D/);
  assert.ok(parsed.warnings.some((warning) => warning.includes("不会自动联网下载")));
});

test("HTML export sends embedded data images to the existing local review pipeline", async () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=";
  const parsed = await parseSourceDocument(new File([
    `<article><h1>视觉材料</h1><p>架构图说明。</p><img src="data:image/png;base64,${png}" alt="内嵌架构图"><img src="figures/local.png" alt="相对路径图"></article>`,
  ], "embedded.html", { type: "text/html" }));
  assert.equal(parsed.embeddedImages?.length, 1);
  assert.equal(parsed.embeddedImages?.[0].mimeType, "image/png");
  assert.equal(parsed.embeddedImages?.[0].altText, "内嵌架构图");
  assert.equal(parsed.skippedEmbeddedImageCount, 1);
  assert.ok(parsed.warnings.some((warning) => warning.includes("等待用户审核")));
});

test("common AI chat JSON exports become ordered conversation fragments", async () => {
  const parsed = await parseSourceDocument(new File([JSON.stringify({ messages: [
    { role: "user", content: "KV Cache 为什么重要？" },
    { role: "assistant", content: [{ type: "text", text: "它减少重复计算。" }] },
  ] })], "agent-chat.json", { type: "application/json" }));
  assert.equal(parsed.kind, "chat-export");
  assert.equal(parsed.sourceKind, "conversation");
  assert.equal(parsed.sourceFormat, "json-chat");
  assert.deepEqual(parsed.fragments.map((fragment) => fragment.role), ["user", "assistant"]);
  assert.deepEqual(parsed.fragments.map((fragment) => fragment.locator.label), ["消息 1 · 用户", "消息 2 · 助手"]);
  assert.match(parsed.content, /减少重复计算/);
});

test("ordinary JSON remains a plain text source instead of being misclassified as a chat", async () => {
  const parsed = await parseSourceDocument(new File([JSON.stringify({ model: "deepseek", context: { cache: true } })], "config.json", { type: "application/json" }));
  assert.equal(parsed.kind, "text");
  assert.equal(parsed.sourceKind, "document");
  assert.equal(parsed.adapter, "plain-text");
});

test("SRT and VTT imports preserve timecoded transcript fragments", async () => {
  const srt = await parseSourceDocument(new File(["1\n00:00:01,250 --> 00:00:04,000\n分页注意力按块管理缓存。\n\n2\n00:00:04,500 --> 00:00:08,000\n这样可以减少显存碎片。"], "lesson.srt", { type: "application/x-subrip" }));
  assert.equal(srt.kind, "transcript");
  assert.equal(srt.sourceKind, "video");
  assert.equal(srt.sourceFormat, "transcript");
  assert.equal(srt.adapter, "transcript");
  assert.equal(srt.fragments[0].locator.type, "timestamp");
  assert.equal(srt.fragments[0].locator.label, "00:00:01.250–00:00:04.000");
  assert.match(srt.content, /\[00:00:04.500–00:00:08.000\]/u);

  const vtt = await parseSourceDocument(new File(["WEBVTT\n\n00:01.000 --> 00:03.500\n视觉编码器提取图像特征。"], "lesson.vtt", { type: "text/vtt" }));
  assert.equal(vtt.fragments[0].locator.value, "00:01.000");
  assert.match(vtt.content, /视觉编码器/u);
});

test("malformed subtitle files fail instead of becoming untraceable plain text", async () => {
  await assert.rejects(
    () => parseSourceDocument(new File(["只有正文，没有时间码"], "broken.srt", { type: "application/x-subrip" })),
    (error: unknown) => error instanceof DocumentParseError && error.code === "DOCUMENT_TRANSCRIPT_INVALID",
  );
});

test("lightweight OCR caps pages and rendering resolution", () => {
  const longDocument = planLightweightOcr(42, 612);
  assert.equal(longDocument.pagesToProcess, LIGHTWEIGHT_OCR_PAGE_LIMIT);
  assert.equal(longDocument.imageCandidatesToCapture, LIGHTWEIGHT_OCR_IMAGE_CANDIDATE_LIMIT);
  assert.equal(longDocument.pageCount, 42);
  assert.ok(longDocument.scale <= 1.8);
  assert.ok(longDocument.scale >= 0.65);

  const shortDocument = planLightweightOcr(3, 2400);
  assert.equal(shortDocument.pagesToProcess, 3);
  assert.equal(shortDocument.scale, 0.65);
});

test("PDF image candidate planning caps scanned pages, output count and rendering scale", () => {
  const large = planPdfImageCandidates(120, 612);
  assert.equal(large.pagesToScan, PDF_IMAGE_SCAN_PAGE_LIMIT);
  assert.equal(large.maximumCandidates, PDF_IMAGE_CANDIDATE_LIMIT);
  assert.ok(large.scale <= 2);
  assert.ok(large.scale >= .65);
  const small = planPdfImageCandidates(2, 2400);
  assert.equal(small.pagesToScan, 2);
  assert.equal(small.scale, .65);
});

test("document evidence resolves PDF pages and DOCX paragraphs without rendering the whole file", () => {
  const content = "[第 1 页]\n概览\n\n[第 2 页 · OCR]\n分页注意力通过块表管理缓存\n\n[第 3 页]\n结论";
  const segments = parseDocumentEvidenceSegments(content);
  assert.equal(segments.length, 3);
  assert.equal(segments[1].label, "第 2 页 · OCR");
  const offset = content.indexOf("块表");
  assert.equal(documentEvidenceLocator(content, offset, "块表管理缓存").label, "第 2 页 · OCR");

  const paragraphs = "[第 1 段]\n背景\n\n[第 2 段]\n核心机制";
  assert.equal(documentEvidenceLocator(paragraphs, paragraphs.indexOf("核心机制")).label, "第 2 段");
});

test("DOCX preflight rejects a highly expanded archive entry before Mammoth decompresses it", () => {
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt32LE(100, 20);
  central.writeUInt32LE(20_000_000, 24);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(0, 16);
  assert.throws(
    () => inspectDocxArchive(Buffer.concat([central, eocd])),
    (error: unknown) => error instanceof DocumentParseError && error.code === "DOCUMENT_ARCHIVE_LIMIT",
  );
});
