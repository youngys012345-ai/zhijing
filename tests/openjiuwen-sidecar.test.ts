import assert from "node:assert/strict";
import test from "node:test";

import { openJiuwenDigestMode, requestOpenJiuwenExtraction } from "../app/lib/openjiuwen-sidecar.ts";

const previousEnv = { ...process.env };

test.afterEach(() => {
  process.env = { ...previousEnv };
});

test("digest mode defaults to disabled and recognizes required mode", () => {
  delete process.env.OPENJIUWEN_DIGEST_MODE;
  assert.equal(openJiuwenDigestMode(), "disabled");
  process.env.OPENJIUWEN_DIGEST_MODE = "required";
  assert.equal(openJiuwenDigestMode(), "required");
});

test("sidecar client sends a bounded authenticated extraction request", async () => {
  process.env.OPENJIUWEN_SIDECAR_URL = "http://127.0.0.1:8765";
  process.env.OPENJIUWEN_SERVICE_TOKEN = "a-secure-token-with-24-characters";
  const result = await requestOpenJiuwenExtraction({
    requestId: "job-1/chunk-1",
    model: "deepseek-chat",
    systemPrompt: "Only JSON",
    userPrompt: "source",
    timeoutMs: 1_000,
  }, async (input, init) => {
    assert.equal(String(input), "http://127.0.0.1:8765/v1/extractions");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer a-secure-token-with-24-characters");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      requestId: "job-1/chunk-1",
      model: "deepseek-chat",
      systemPrompt: "Only JSON",
      userPrompt: "source",
    });
    return Response.json({
      requestId: "job-1/chunk-1",
      content: "{\"concepts\":[]}",
      trace: {
        framework: "openjiuwen",
        frameworkVersion: "0.1.22",
        workflowId: "zhijing_source_linked_extraction",
        durationMs: 20,
        events: ["workflow_started", "workflow_completed"],
      },
    });
  });
  assert.equal(result.trace.frameworkVersion, "0.1.22");
});

test("sidecar client rejects insecure non-loopback HTTP by default", async () => {
  process.env.OPENJIUWEN_SIDECAR_URL = "http://openjiuwen.internal:8765";
  process.env.OPENJIUWEN_SERVICE_TOKEN = "a-secure-token-with-24-characters";
  await assert.rejects(
    requestOpenJiuwenExtraction({
      requestId: "job-1",
      model: "deepseek-chat",
      systemPrompt: "Only JSON",
      userPrompt: "source",
      timeoutMs: 1_000,
    }, async () => Response.json({})),
    (error: Error & { code?: string }) => error.code === "OPENJIUWEN_URL_INVALID",
  );
});

test("sidecar client propagates its bounded timeout", async () => {
  process.env.OPENJIUWEN_SIDECAR_URL = "http://127.0.0.1:8765";
  process.env.OPENJIUWEN_SERVICE_TOKEN = "a-secure-token-with-24-characters";
  await assert.rejects(
    requestOpenJiuwenExtraction({
      requestId: "job-timeout",
      model: "deepseek-chat",
      systemPrompt: "Only JSON",
      userPrompt: "source",
      timeoutMs: 5,
    }, async (_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    })),
    (error: Error) => error.name === "TimeoutError",
  );
});

