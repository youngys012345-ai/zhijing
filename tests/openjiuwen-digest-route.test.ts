import assert from "node:assert/strict";
import test from "node:test";

import { POST } from "../app/api/knowledge-digests/preview/route.ts";

test("digest preview uses required openJiuwen orchestration and exposes a sanitized trace", async () => {
  const originalFetch = globalThis.fetch;
  const original = {
    key: process.env.DEEPSEEK_API_KEY,
    models: process.env.DEEPSEEK_MODELS,
    mode: process.env.OPENJIUWEN_DIGEST_MODE,
    url: process.env.OPENJIUWEN_SIDECAR_URL,
    token: process.env.OPENJIUWEN_SERVICE_TOKEN,
  };
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  process.env.OPENJIUWEN_DIGEST_MODE = "required";
  process.env.OPENJIUWEN_SIDECAR_URL = "http://127.0.0.1:8765";
  process.env.OPENJIUWEN_SERVICE_TOKEN = "test-sidecar-token-with-24-chars";
  let calls = 0;
  globalThis.fetch = (async (input, init) => {
    calls += 1;
    assert.equal(String(input), "http://127.0.0.1:8765/v1/extractions");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-sidecar-token-with-24-chars");
    const body = JSON.parse(String(init?.body)) as { requestId?: string; systemPrompt?: string; userPrompt?: string };
    assert.match(body.requestId ?? "", /\/extract$/u);
    assert.ok(body.systemPrompt);
    assert.match(body.userPrompt ?? "", /SOURCE_CHUNK/u);
    return Response.json({
      requestId: body.requestId,
      content: JSON.stringify({
        concepts: [{
          ref: "c1",
          title: "检索增强生成（RAG）",
          ontologyType: "method",
          summary: "先检索外部证据，再依据证据生成回答。",
          keyPoints: ["检索外部知识库"],
          aliases: ["RAG"],
          confidence: 0.97,
          importance: "core",
          importanceReason: "来源直接解释了完整机制。",
          rootCandidate: true,
          evidence: [{
            conversationId: "public-rag-conversation",
            messageId: "2",
            quote: "检索增强生成（RAG）会先从外部知识库检索相关证据",
          }],
        }],
        relations: [],
        corrections: [],
      }),
      trace: {
        framework: "openjiuwen",
        frameworkVersion: "0.1.22",
        workflowId: "zhijing_source_linked_extraction_test",
        durationMs: 123,
        events: ["workflow_started", "llm_extraction_completed", "workflow_completed"],
      },
    });
  }) as typeof fetch;

  try {
    const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jobId: "openjiuwen-contract-route-1",
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{
          id: "public-rag-conversation",
          title: "检索增强生成",
          messages: [
            { id: "1", role: "user", text: "什么是检索增强生成？" },
            { id: "2", role: "assistant", text: "检索增强生成（RAG）会先从外部知识库检索相关证据，再让生成模型依据证据回答问题。" },
          ],
        }],
        sourceDocuments: [],
        knowledge: { nodes: [], documents: {}, aliases: {} },
      }),
    }));
    const payload = await response.json() as {
      orchestration?: { mode?: string; framework?: string; runs?: { frameworkVersion?: string; workflowId?: string }[] };
      candidates?: { evidence?: unknown[] }[];
    };
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
    assert.equal(payload.orchestration?.mode, "required");
    assert.equal(payload.orchestration?.framework, "openjiuwen");
    assert.equal(payload.orchestration?.runs?.[0]?.frameworkVersion, "0.1.22");
    assert.equal(payload.candidates?.[0]?.evidence?.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      DEEPSEEK_API_KEY: original.key,
      DEEPSEEK_MODELS: original.models,
      OPENJIUWEN_DIGEST_MODE: original.mode,
      OPENJIUWEN_SIDECAR_URL: original.url,
      OPENJIUWEN_SERVICE_TOKEN: original.token,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("required openJiuwen mode fails explicitly without falling back to the direct provider", async () => {
  const originalFetch = globalThis.fetch;
  const original = {
    key: process.env.DEEPSEEK_API_KEY,
    models: process.env.DEEPSEEK_MODELS,
    mode: process.env.OPENJIUWEN_DIGEST_MODE,
    url: process.env.OPENJIUWEN_SIDECAR_URL,
    token: process.env.OPENJIUWEN_SERVICE_TOKEN,
  };
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  process.env.OPENJIUWEN_DIGEST_MODE = "required";
  process.env.OPENJIUWEN_SIDECAR_URL = "http://127.0.0.1:8765";
  process.env.OPENJIUWEN_SERVICE_TOKEN = "test-sidecar-token-with-24-chars";
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return Response.json({ error: "workflow unavailable", code: "WORKFLOW_FAILED" }, { status: 503 });
  }) as typeof fetch;

  try {
    const response = await POST(new Request("http://localhost/api/knowledge-digests/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jobId: "openjiuwen-required-failure-1",
        providerId: "deepseek",
        modelId: "deepseek-flash",
        conversations: [{
          id: "public-failure-conversation",
          title: "失败链路",
          messages: [
            { id: "1", role: "user", text: "什么是知识消化？" },
            { id: "2", role: "assistant", text: "知识消化会把来源转换为可审核的知识变更建议。" },
          ],
        }],
        sourceDocuments: [],
        knowledge: { nodes: [], documents: {}, aliases: {} },
      }),
    }));
    const payload = await response.json() as { code?: string; error?: string };
    assert.equal(response.status, 503);
    assert.equal(payload.code, "WORKFLOW_FAILED");
    assert.match(payload.error ?? "", /workflow unavailable/u);
    assert.equal(calls, 1, "required mode must not issue a second direct-provider request");
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      DEEPSEEK_API_KEY: original.key,
      DEEPSEEK_MODELS: original.models,
      OPENJIUWEN_DIGEST_MODE: original.mode,
      OPENJIUWEN_SIDECAR_URL: original.url,
      OPENJIUWEN_SERVICE_TOKEN: original.token,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

