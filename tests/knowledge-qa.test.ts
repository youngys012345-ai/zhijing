import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/knowledge-qa/route.ts";
import { evaluateKnowledgeQaGrounding } from "../app/lib/knowledge-qa-grounding.ts";
import { retrieveKnowledgeContext } from "../app/lib/knowledge-qa.ts";

const nodes = [
  { id: "inference", title: "推理服务", primaryParentId: "ai", additionalParentIds: [] },
  { id: "paged", title: "分页注意力（PagedAttention）", primaryParentId: "inference", additionalParentIds: [] },
];
const documents = {
  inference: { summary: "在线推理关注吞吐与延迟。", sections: [{ title: "调度", body: "连续批处理提高服务吞吐。" }], keyPoints: ["吞吐", "延迟"] },
  paged: { summary: "PagedAttention 使用分页块管理 KV Cache。", sections: [{ title: "显存管理", body: "按需分配块以减少显存碎片。" }], keyPoints: ["KV Cache", "分页块"], sourceDocumentIds: ["paper"] },
};
const conversations = [
  { id: "archived", title: "vLLM 显存优化", tags: ["paged"], archived: true, messages: [{ role: "user" as const, text: "为什么会有显存碎片？" }, { role: "ai" as const, text: "分页块能降低 KV Cache 的外部碎片。" }] },
  { id: "live", title: "未归档私有讨论", tags: ["paged"], messages: [{ role: "user" as const, text: "机密优化方案" }] },
];

test("retrieves matching knowledge cards and archived evidence", () => {
  const results = retrieveKnowledgeContext("PagedAttention 如何减少 KV Cache 显存碎片？", nodes, documents, conversations, [{ id: "paper", name: "PagedAttention 论文笔记.pdf", content: "[第 1 页]\n研究背景。\n\n[第 2 页]\n分页块按需映射 KV Cache，减少显存碎片。" }]);
  assert.ok(results.some((result) => result.kind === "knowledge-card" && result.nodeId === "paged"));
  assert.ok(results.some((result) => result.kind === "archived-conversation" && result.id.includes("archived")));
  const documentResult = results.find((result) => result.kind === "source-document" && result.id.includes("paper"));
  assert.equal(documentResult?.documentId, "paper");
  assert.equal(documentResult?.locatorLabel, "第 2 页");
  assert.ok(results.every((result) => !result.id.includes("live")));
});

test("returns no fallback source for an unrelated question", () => {
  assert.deepEqual(retrieveKnowledgeContext("请说明古典音乐和声写作", nodes, documents, conversations), []);
});

test("retrieves only accepted visual card content as an image evidence source", () => {
  const visualDocuments = {
    ...documents,
    paged: {
      ...documents.paged,
      mediaRefs: [{ assetId: "asset-block-table", caption: "分页注意力块表", altText: "逻辑块到物理 KV Cache 块的映射", sourceRefId: "image:asset-block-table" }],
      blocks: [
        { id: "visual-image:asset-block-table", type: "image" as const, assetId: "asset-block-table", caption: "分页注意力块表", altText: "逻辑块到物理 KV Cache 块的映射", sourceRefId: "image:asset-block-table" },
        { id: "visual-ocr:asset-block-table", type: "quote" as const, text: "logical block maps to physical block", attribution: "图片 OCR（模型识别，需人工核对）", sourceRefId: "image:asset-block-table" },
      ],
    },
  };
  const results = retrieveKnowledgeContext("logical block 如何映射到 physical block？", nodes, visualDocuments, conversations, [], 8);
  const image = results.find((result) => result.kind === "image");
  assert.equal(image?.assetId, "asset-block-table");
  assert.match(image?.excerpt ?? "", /logical block maps to physical block/u);
  assert.equal(image?.nodeId, "paged");
});

test("retrieval is isolated to the supplied library snapshot", () => {
  const currentLibrary = retrieveKnowledgeContext("量子纠错是什么？", nodes, documents, conversations);
  const otherLibrary = retrieveKnowledgeContext("量子纠错是什么？", [{ id: "quantum", title: "量子纠错" }], { quantum: { summary: "通过冗余量子态检测错误。", sections: [], keyPoints: [] } }, []);
  assert.equal(currentLibrary.length, 0);
  assert.equal(otherLibrary[0]?.nodeId, "quantum");
});

test("image evidence never crosses the supplied library boundary", () => {
  const privateImageDocuments = {
    private: {
      summary: "另一个知识库的私有图片卡片。",
      sections: [],
      keyPoints: [],
      mediaRefs: [{ assetId: "other-library-image", caption: "跨库隔离标记 ZK-941", altText: "仅属于另一个知识库", sourceRefId: "image:other-library-image" }],
      blocks: [{ id: "visual-ocr:other-library-image", type: "quote" as const, text: "ZK-941 只允许在另一个知识库检索", attribution: "图片 OCR", sourceRefId: "image:other-library-image" }],
    },
  };
  const currentLibrary = retrieveKnowledgeContext("ZK-941 是什么？", nodes, documents, conversations);
  const otherLibrary = retrieveKnowledgeContext("ZK-941 是什么？", [{ id: "private", title: "私有视觉知识" }], privateImageDocuments, []);
  assert.equal(currentLibrary.length, 0);
  assert.equal(otherLibrary.some((result) => result.kind === "image" && result.assetId === "other-library-image"), true);
});

test("knowledge QA API rejects empty retrieval context before calling a model", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("must not call"); };
  try {
    const response = await POST(new Request("http://localhost/api/knowledge-qa", { method: "POST", body: JSON.stringify({ question: "未知问题", sources: [] }) }));
    assert.equal(response.status, 422);
    assert.equal((await response.json() as { code: string }).code, "NO_KNOWLEDGE_MATCH");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("knowledge QA API sends bounded sources and returns the grounded answer", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamBody: { messages?: { role: string; content: string }[]; stream?: boolean } = {};
  globalThis.fetch = async (_input, init) => {
    upstreamBody = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ message: { content: "PagedAttention 通过分页块减少碎片。[1]" } }] });
  };
  try {
    const response = await POST(new Request("http://localhost/api/knowledge-qa", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question: "它如何减少碎片？",
        providerId: "openai",
        modelId: "test-model",
        apiKey: "personal-test-key",
        sources: [{ id: "knowledge-card:paged", nodeId: "paged", title: "PagedAttention", kind: "knowledge-card", excerpt: "使用分页块管理 KV Cache。" }],
      }),
    }));
    assert.equal(response.status, 200);
    const payload = await response.json() as { answer: string; grounding: { status: string } };
    assert.equal(payload.answer, "PagedAttention 通过分页块减少碎片。[1]");
    assert.equal(payload.grounding.status, "covered");
    assert.equal(upstreamBody.stream, false);
    assert.match(upstreamBody.messages?.[1]?.content ?? "", /knowledge_sources/);
    assert.doesNotMatch(JSON.stringify(upstreamBody), /personal-test-key/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("grounding check distinguishes citation coverage from unsupported numbering", () => {
  const covered = evaluateKnowledgeQaGrounding("分页块降低显存碎片。[1]\n块表维护映射。[2]", 2);
  assert.equal(covered.status, "covered");
  assert.equal(covered.citationCoverage, 1);
  assert.deepEqual(covered.citedSourceIndexes, [1, 2]);

  const caution = evaluateKnowledgeQaGrounding("分页块降低显存碎片。[1]\n块表维护映射。另一个结论引用不存在来源。[9]", 2);
  assert.equal(caution.status, "caution");
  assert.ok(caution.citationCoverage < 1);
  assert.deepEqual(caution.invalidCitationIndexes, [9]);
});

test("knowledge QA API preserves structured rate-limit and network failures", async () => {
  const originalFetch = globalThis.fetch;
  const requestBody = {
    question: "分页注意力是什么？",
    providerId: "openai",
    modelId: "test-model",
    apiKey: "personal-test-key",
    sources: [{ id: "knowledge-card:paged", nodeId: "paged", title: "分页注意力", kind: "knowledge-card", excerpt: "分页管理 KV Cache。" }],
  };
  try {
    globalThis.fetch = async () => Response.json({ error: { message: "rate limited" } }, { status: 429 });
    const limited = await POST(new Request("http://localhost/api/knowledge-qa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody) }));
    assert.equal(limited.status, 429);
    assert.equal((await limited.json() as { code: string }).code, "RATE_LIMIT");

    globalThis.fetch = async () => { throw new TypeError("offline"); };
    const offline = await POST(new Request("http://localhost/api/knowledge-qa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody) }));
    assert.equal(offline.status, 502);
    const payload = await offline.json() as { code: string; retryable: boolean };
    assert.equal(payload.code, "NETWORK_ERROR");
    assert.equal(payload.retryable, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

