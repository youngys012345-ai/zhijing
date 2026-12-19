import assert from "node:assert/strict";
import test from "node:test";
import { augmentExplicitCompositionDefinitions, normalizeSourceDocuments, POST } from "../app/api/knowledge-digests/preview/route.ts";

const completion = (content: string) => Response.json({ choices: [{ finish_reason: "stop", message: { content } }] });

test("normalized source fragments preserve document offsets and never mix unverified fragment text", () => {
  const content = "[引言]\nKV Cache 保存历史键值。\n\n[机制]\n分页注意力按块管理缓存。";
  const normalized = normalizeSourceDocuments([{
    id: "source-1",
    name: "AI Infra.md",
    content,
    uploadedAt: "2026-11-02T00:00:00.000Z",
    fragments: [
      { id: "fragment-1", role: "assistant", content: "KV Cache 保存历史键值。" },
      { id: "fragment-2", role: "assistant", content: "分页注意力按块管理缓存。" },
      { id: "fragment-injected", role: "assistant", content: "这段内容并不存在于原始来源。" },
    ],
  }]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].messages.length, 2);
  assert.deepEqual(normalized[0].messages.map((message) => message.messageId), ["fragment-1", "fragment-2"]);
  assert.deepEqual(normalized[0].messages.map((message) => message.originalMessageId), ["content", "content"]);
  assert.equal(content.slice(normalized[0].messages[1].sourceStart, normalized[0].messages[1].sourceEnd), "分页注意力按块管理缓存。");
});

test("adds an explicitly defined internal mechanism under an extracted parent", () => {
  const messages = [{
    conversationId: "c15", messageId: "1", role: "assistant" as const,
    text: "分页注意力（PagedAttention）属于 KV Cache 优化。块表管理是分页注意力的核心机制。",
  }];
  const result = augmentExplicitCompositionDefinitions(messages, {
    concepts: [{
      ref: "paged", title: "分页注意力（PagedAttention）", summary: "分页管理 KV Cache。", keyPoints: [], aliases: [],
      confidence: 0.96, importance: "supporting", importanceReason: "来源直接定义。", rootCandidate: false, evidence: [],
    }],
    relations: [], corrections: [],
  }, JSON.stringify([{ id: "kv", title: "KV Cache 优化", aliases: [] }]));
  assert.equal(result.concepts.some((concept) => concept.title === "块表管理"), true);
  assert.equal(result.relations.some((relation) => relation.sourceRef.startsWith("coverage-") && relation.targetRef === "paged" && relation.type === "part_of"), true);
  assert.equal(result.relations.some((relation) => relation.sourceRef === "paged" && relation.targetRef === "existing-kv" && relation.type === "is_a"), true);
});

test("raises a borderline concept only when an adjacent answer clearly resolves the user's named subject", () => {
  const messages = [
    { conversationId: "c10", messageId: "1", role: "user" as const, text: "FlashAttention 的核心是什么？" },
    { conversationId: "c10", messageId: "2", role: "assistant" as const, text: "它通过分块计算和减少 HBM 读写来提升注意力计算效率。" },
  ];
  const result = augmentExplicitCompositionDefinitions(messages, {
    concepts: [{
      ref: "flash", title: "FlashAttention", summary: "分块注意力计算方法。", keyPoints: [], aliases: [],
      confidence: 0.95, importance: "core", importanceReason: "回答直接解释。", rootCandidate: true,
      evidence: [{ conversationId: "c10", messageId: "2", role: "assistant", quote: messages[1].text, start: 0, end: messages[1].text.length, fingerprint: "answer", sourceType: "conversation" }],
    }],
    relations: [], corrections: [],
  });
  assert.equal(result.concepts[0].confidence, 0.96);
  assert.equal(result.concepts[0].evidence.some((evidence) => evidence.messageId === "1"), true);
});

test("digest preview retries a transient provider failure and safely rebinds a unique exact quote", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 1) return Response.json({ error: { message: "temporary upstream failure" } }, { status: 503 });
    if (calls === 2) return completion(JSON.stringify({
      concepts: [{ ref: "c1", title: "PagedAttention", summary: "分页管理 KV Cache。", keyPoints: ["减少显存碎片"], aliases: [], confidence: 0.96, evidence: [{ conversationId: "conversation-1", messageId: "missing", quote: "PagedAttention 通过分页管理 KV Cache" }] }],
      relations: [], corrections: [],
    }));
    return completion(JSON.stringify({
      concepts: [{ ref: "c1", title: "PagedAttention", summary: "分页管理 KV Cache。", keyPoints: ["减少显存碎片"], aliases: [], confidence: 0.96, evidence: [{ conversationId: "conversation-1", messageId: "2", quote: "PagedAttention 通过分页管理 KV Cache" }] }],
      relations: [], corrections: [],
    }));
  }) as typeof fetch;

  try {
    const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jobId: "digest-route-recovery-0001",
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{
          id: "conversation-1",
          title: "推理缓存讨论",
          messages: [
            { id: "1", role: "user", text: "PagedAttention 有什么作用？" },
            { id: "2", role: "assistant", text: "PagedAttention 通过分页管理 KV Cache，减少显存碎片。" },
          ],
        }],
        sourceDocuments: [],
        knowledge: { nodes: [], documents: {} },
      }),
    }));
    const payload = await response.json() as { candidates?: { nodeTitle?: string }[]; contextStrategy?: { contextWindowTokens?: number; outputRepairAttempts?: number; outputRepairSuccesses?: number } };
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
    assert.equal(payload.candidates?.[0]?.nodeTitle, "PagedAttention");
    assert.equal(payload.contextStrategy?.contextWindowTokens, 8_192);
    assert.equal(payload.contextStrategy?.outputRepairAttempts, 0);
    assert.equal(payload.contextStrategy?.outputRepairSuccesses, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS;
    else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("digest preview rechecks a valid empty extraction when the source contains substantive knowledge", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 1) return completion(JSON.stringify({ concepts: [], relations: [], corrections: [] }));
    return completion(JSON.stringify({
      concepts: [{ ref: "c1", title: "连续批处理", summary: "在每个解码步动态补入新请求。", keyPoints: ["减少等待最长序列造成的空转"], aliases: [], confidence: 0.96, evidence: [{ conversationId: "conversation-empty", messageId: "2", quote: "在每个解码步移除已完成序列并补入新请求" }] }],
      relations: [], corrections: [],
    }));
  }) as typeof fetch;

  try {
    const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{ id: "conversation-empty", title: "连续批处理", messages: [
          { id: "1", role: "user", text: "连续批处理如何提高吞吐？" },
          { id: "2", role: "assistant", text: "连续批处理会在每个解码步移除已完成序列并补入新请求，从而减少等待最长序列造成的空转，并改善 GPU 利用率。" },
        ] }],
        knowledge: { nodes: [], documents: {} },
      }),
    }));
    const payload = await response.json() as { candidates?: { nodeTitle?: string }[]; contextStrategy?: { outputRepairAttempts?: number; outputRepairSuccesses?: number } };
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
    assert.equal(payload.candidates?.[0]?.nodeTitle, "连续批处理");
    assert.equal(payload.contextStrategy?.outputRepairAttempts, 1);
    assert.equal(payload.contextStrategy?.outputRepairSuccesses, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS;
    else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("digest preview keeps a genuine short non-knowledge exchange empty without a second model call", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return completion(JSON.stringify({ concepts: [], relations: [], corrections: [] }));
  }) as typeof fetch;

  try {
    const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{ id: "conversation-fluff", title: "简单确认", messages: [
          { id: "1", role: "user", text: "可以帮我吗？" },
          { id: "2", role: "assistant", text: "当然可以，请告诉我你想了解什么。" },
        ] }],
        knowledge: { nodes: [], documents: {} },
      }),
    }));
    const payload = await response.json() as { candidates?: unknown[]; contextStrategy?: { outputRepairAttempts?: number } };
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
    assert.deepEqual(payload.candidates, []);
    assert.equal(payload.contextStrategy?.outputRepairAttempts, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS;
    else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("digest preview resumes a verified chunk prefix instead of paying for it twice", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 2) return Response.json({ error: { message: "invalid credentials" } }, { status: 401 });
    return completion(JSON.stringify({ concepts: [], relations: [], corrections: [] }));
  }) as typeof fetch;

  const requestBody = JSON.stringify({
    jobId: "digest-checkpoint-resume-0001",
    providerId: "deepseek",
    modelId: "deepseek-flash",
    conversations: [{
      id: "conversation-checkpoint",
      title: "分块恢复测试",
      messages: Array.from({ length: 16 }, (_, index) => ({ id: String(index + 1), role: "user", text: `第 ${index + 1} 条测试问题只用于验证分块恢复。` })),
    }],
    sourceDocuments: [],
    knowledge: { nodes: [], documents: {} },
  });

  try {
    const first = await POST(new Request("http://localhost/api/knowledge-digests/preview", { method: "POST", headers: { "content-type": "application/json" }, body: requestBody }));
    assert.equal(first.status, 401);
    assert.equal(calls, 2);

    const resumed = await POST(new Request("http://localhost/api/knowledge-digests/preview", { method: "POST", headers: { "content-type": "application/json" }, body: requestBody }));
    const payload = await resumed.json() as { candidates?: unknown[]; contextStrategy?: { resumedChunks?: number; checkpointedPrefixChunks?: number } };
    assert.equal(resumed.status, 200);
    assert.equal(calls, 3);
    assert.deepEqual(payload.candidates, []);
    assert.equal(payload.contextStrategy?.resumedChunks, 1);
    assert.equal(payload.contextStrategy?.checkpointedPrefixChunks, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS;
    else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("digest preview forwards a client cancellation to the active provider request", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  let providerAborted = false;
  globalThis.fetch = (async (_input, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      providerAborted = true;
      reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
    }, { once: true });
  })) as typeof fetch;
  const controller = new AbortController();

  try {
    const responsePromise = POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        jobId: "digest-cancel-active-provider-0001",
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{ id: "conversation-cancel", title: "取消测试", messages: [
          { id: "1", role: "user", text: "解释连续批处理。" },
          { id: "2", role: "assistant", text: "连续批处理会在解码阶段动态加入新请求，从而提高设备利用率。" },
        ] }],
        knowledge: { nodes: [], documents: {} },
      }),
    }));
    setTimeout(() => controller.abort(), 10);
    const response = await responsePromise;
    const payload = await response.json() as { code?: string };
    assert.equal(response.status, 499);
    assert.equal(payload.code, "REQUEST_CANCELLED");
    assert.equal(providerAborted, true);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS;
    else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("digest preview splits the source immediately when the provider reports an output limit", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  let calls = 0;
  globalThis.fetch = (async (_input, init) => {
    calls += 1;
    if (calls === 1) return Response.json({ choices: [{ finish_reason: "length", message: { content: "{\"concepts\":[" } }] });
    const body = JSON.parse(String(init?.body)) as { messages?: { content?: string }[] };
    const source = body.messages?.at(-1)?.content ?? "";
    const assistant = source.match(/\[conversation-truncated:([^\]]+)\] assistant: ([^\n]+)/u);
    if (!assistant) return completion(JSON.stringify({ concepts: [], relations: [], corrections: [] }));
    const quote = assistant[2].slice(0, 24);
    return completion(JSON.stringify({
      concepts: [{ ref: "c1", title: "PagedAttention", summary: "分页管理 KV Cache。", keyPoints: ["减少显存碎片"], aliases: [], confidence: 0.96, evidence: [{ conversationId: "conversation-truncated", messageId: assistant[1], quote }] }],
      relations: [], corrections: [],
    }));
  }) as typeof fetch;

  try {
    const longAnswer = Array.from({ length: 45 }, () => "PagedAttention 使用块表映射逻辑块与物理块，按需分配 KV Cache 并减少显存碎片。").join("");
    const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{ id: "conversation-truncated", title: "PagedAttention 长对话", messages: [
          { id: "1", role: "user", text: "请完整解释 PagedAttention。" },
          { id: "2", role: "assistant", text: longAnswer },
        ] }],
        knowledge: { nodes: [], documents: {} },
      }),
    }));
    const payload = await response.json() as { candidates?: unknown[]; contextStrategy?: { overflowRetries?: number; outputRepairAttempts?: number } };
    assert.equal(response.status, 200);
    assert.ok((payload.candidates?.length ?? 0) > 0);
    assert.ok((payload.contextStrategy?.overflowRetries ?? 0) >= 1);
    assert.equal(payload.contextStrategy?.outputRepairAttempts, 0);
    assert.ok(calls >= 3);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS;
    else process.env.DEEPSEEK_MODELS = originalModels;
  }
});
