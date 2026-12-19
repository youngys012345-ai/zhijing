import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/knowledge-assets/analyze/route.ts";

const requestBody = (overrides: Record<string, unknown> = {}) => ({
  consent: true,
  stage: "screen",
  providerId: "deepseek",
  modelId: "deepseek-flash",
  image: { name: "diagram.png", dataUrl: "data:image/png;base64,iVBORw0KGgo=" },
  candidateNodes: [{ id: "kv", title: "KV Cache 优化", summary: "缓存管理" }],
  ...overrides,
});

test("vision route verifies risky directions and preserves safe content on verifier failure", async () => {
  const previousReview = process.env.VISUAL_RELATION_DIRECTION_REVIEW;
  process.env.VISUAL_RELATION_DIRECTION_REVIEW = "true";
  const originalFetch = globalThis.fetch;
  const previous = { key: process.env.DEEPSEEK_API_KEY, models: process.env.DEEPSEEK_MODELS, demo: process.env.DEMO_AUTH_ENABLED };
  process.env.DEEPSEEK_API_KEY = "test-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  process.env.DEMO_AUTH_ENABLED = "false";
  try {
    for (const fail of [false, true]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        if (calls === 2 && fail) throw new Error("offline");
        const content = calls === 1 ? {
          useful: true, relevanceScore: .9, imageType: "diagram",
          relations: [
            { source: "数据", target: "模型", type: "输入", evidence: "箭头" },
            { source: "控制", target: "数据", type: "反馈", evidence: "闭环" },
          ],
        } : { verdicts: [{ id: 1, action: "reject", evidence: "找不到回流箭头" }] };
        return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
      };
      const response = await POST(new Request("http://localhost/api/knowledge-assets/analyze", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody({ stage: "relate" })),
      }));
      const body = await response.json() as { analysis: { relations: { source: string }[]; warnings: string[] } };
      assert.equal(response.status, 200);
      assert.equal(calls, 2);
      assert.deepEqual(body.analysis.relations.map((relation) => relation.source), ["数据"]);
      assert.equal(body.analysis.warnings.length, 1);
    }
  } finally {
    if (previousReview === undefined) delete process.env.VISUAL_RELATION_DIRECTION_REVIEW; else process.env.VISUAL_RELATION_DIRECTION_REVIEW = previousReview;
    globalThis.fetch = originalFetch;
    for (const [name, value] of [["DEEPSEEK_API_KEY", previous.key], ["DEEPSEEK_MODELS", previous.models], ["DEMO_AUTH_ENABLED", previous.demo]]) {
      if (value === undefined) delete process.env[name!]; else process.env[name!] = value;
    }
  }
});

test("vision route requires explicit outbound-image consent", async () => {
  const response = await POST(new Request("http://localhost/api/knowledge-assets/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(requestBody({ consent: false })),
  }));
  assert.equal(response.status, 400);
  assert.equal((await response.json() as { code: string }).code, "IMAGE_TRANSFER_CONSENT_REQUIRED");
});

test("vision route sends low-detail screening and normalizes model node ids", async () => {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.DEEPSEEK_API_KEY;
  const previousModels = process.env.DEEPSEEK_MODELS;
  const previousDemo = process.env.DEMO_AUTH_ENABLED;
  let upstreamBody: Record<string, unknown> | undefined;
  process.env.DEMO_AUTH_ENABLED = "false";
  process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  globalThis.fetch = async (_input, init) => {
    upstreamBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      useful: true,
      relevanceScore: .88,
      imageType: "diagram",
      caption: "块表结构",
      altText: "分页块表映射图",
      summary: "展示逻辑块到物理块的映射。",
      suggestedNodes: [
        { nodeId: "kv", confidence: .92, reason: "直接解释缓存分页" },
        { nodeId: "invented", confidence: .99, reason: "不存在的节点" },
      ],
    }) } }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = await POST(new Request("http://localhost/api/knowledge-assets/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requestBody()),
    }));
    assert.equal(response.status, 200);
    const body = await response.json() as { analysis: { stage: string; suggestedNodes: { nodeId: string }[]; ocrText: string } };
    assert.equal(body.analysis.stage, "screen");
    assert.deepEqual(body.analysis.suggestedNodes.map((item) => item.nodeId), ["kv"]);
    assert.equal(body.analysis.ocrText, "");
    const messages = upstreamBody?.messages as { content: unknown }[];
    const userContent = messages[1]?.content as { type: string; image_url?: { detail?: string } }[];
    assert.equal(userContent[1]?.image_url?.detail, "low");
    assert.equal(upstreamBody?.stream, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previousKey;
    if (previousModels === undefined) delete process.env.DEEPSEEK_MODELS; else process.env.DEEPSEEK_MODELS = previousModels;
    if (previousDemo === undefined) delete process.env.DEMO_AUTH_ENABLED; else process.env.DEMO_AUTH_ENABLED = previousDemo;
  }
});
