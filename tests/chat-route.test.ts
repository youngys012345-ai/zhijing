import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/chat/route.ts";

const upstreamStream = (events: string[]) => new Response(new ReadableStream<Uint8Array>({
  start(controller) {
    const encoder = new TextEncoder();
    events.forEach((event) => controller.enqueue(encoder.encode(`data: ${event}\n\n`)));
    controller.close();
  },
}), { status: 200, headers: { "content-type": "text/event-stream" } });

const chatRequest = () => new Request("http://localhost/api/chat", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    providerId: "deepseek",
    modelId: "deepseek-flash",
    messages: [{ role: "user", content: "请解释断流处理" }],
  }),
});

test("chat route marks an upstream close without a finish marker as incomplete", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  globalThis.fetch = (async () => upstreamStream([
    JSON.stringify({ choices: [{ delta: { content: "已经生成的部分内容" }, finish_reason: null }] }),
  ])) as typeof fetch;
  try {
    const response = await POST(chatRequest());
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as { type: string; code?: string; text?: string });
    assert.deepEqual(events.map((event) => event.type), ["content", "error"]);
    assert.equal(events[1].code, "UPSTREAM_STREAM_INCOMPLETE");
    assert.match(events[1].text ?? "", /已保留当前内容/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS; else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("chat route accepts a provider finish reason even without a DONE sentinel", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  const originalModels = process.env.DEEPSEEK_MODELS;
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  globalThis.fetch = (async () => upstreamStream([
    JSON.stringify({ choices: [{ delta: { content: "完整回答" }, finish_reason: "stop" }] }),
  ])) as typeof fetch;
  try {
    const response = await POST(chatRequest());
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as { type: string; code?: string });
    assert.deepEqual(events.map((event) => event.type), ["content"]);
    assert.equal(events.some((event) => event.code === "UPSTREAM_STREAM_INCOMPLETE"), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = originalKey;
    if (originalModels === undefined) delete process.env.DEEPSEEK_MODELS; else process.env.DEEPSEEK_MODELS = originalModels;
  }
});

test("chat route distinguishes waiting for the first token from a generic stream failure", async () => {
  const originalFetch = globalThis.fetch;
  const previous = { key: process.env.DEEPSEEK_API_KEY, models: process.env.DEEPSEEK_MODELS, first: process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS, total: process.env.CHAT_TOTAL_TIMEOUT_MS };
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS = "20";
  process.env.CHAT_TOTAL_TIMEOUT_MS = "500";
  globalThis.fetch = (async (_input, init) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), { once: true });
    },
  }), { status: 200 })) as typeof fetch;
  try {
    const response = await POST(chatRequest());
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as { type: string; code?: string });
    assert.equal(events.at(-1)?.code, "PROVIDER_FIRST_TOKEN_TIMEOUT");
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previous.key;
    if (previous.models === undefined) delete process.env.DEEPSEEK_MODELS; else process.env.DEEPSEEK_MODELS = previous.models;
    if (previous.first === undefined) delete process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS; else process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS = previous.first;
    if (previous.total === undefined) delete process.env.CHAT_TOTAL_TIMEOUT_MS; else process.env.CHAT_TOTAL_TIMEOUT_MS = previous.total;
  }
});

test("chat route preserves partial output when the total generation deadline is reached", async () => {
  const originalFetch = globalThis.fetch;
  const previous = { key: process.env.DEEPSEEK_API_KEY, models: process.env.DEEPSEEK_MODELS, first: process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS, total: process.env.CHAT_TOTAL_TIMEOUT_MS };
  process.env.DEEPSEEK_API_KEY = "test-admin-key";
  process.env.DEEPSEEK_MODELS = "deepseek-flash";
  process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS = "500";
  process.env.CHAT_TOTAL_TIMEOUT_MS = "30";
  globalThis.fetch = (async (_input, init) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "已生成内容" }, finish_reason: null }] })}\n\n`));
      init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), { once: true });
    },
  }), { status: 200 })) as typeof fetch;
  try {
    const response = await POST(chatRequest());
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as { type: string; code?: string; text?: string });
    assert.equal(events[0].text, "已生成内容");
    assert.equal(events.at(-1)?.code, "PROVIDER_TOTAL_TIMEOUT");
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previous.key;
    if (previous.models === undefined) delete process.env.DEEPSEEK_MODELS; else process.env.DEEPSEEK_MODELS = previous.models;
    if (previous.first === undefined) delete process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS; else process.env.CHAT_FIRST_TOKEN_TIMEOUT_MS = previous.first;
    if (previous.total === undefined) delete process.env.CHAT_TOTAL_TIMEOUT_MS; else process.env.CHAT_TOTAL_TIMEOUT_MS = previous.total;
  }
});
