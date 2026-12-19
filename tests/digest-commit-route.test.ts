import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/knowledge-digests/commit/route.ts";

const candidate = {
  id: "create-paged",
  operation: "create_node",
  title: "新建知识点：PagedAttention",
  nodeTitle: "PagedAttention",
  temporaryNodeId: "digest-paged",
  parentNodeId: "ai",
  summary: "分页管理 KV Cache。",
  keyPoints: [],
  confidence: 0.95,
  risk: "low",
  defaultSelected: true,
  evidence: [{ conversationId: "conversation", messageId: "1", role: "assistant", quote: "PagedAttention", start: 0, end: 14, fingerprint: "commit-evidence" }],
  reason: "测试",
};

const basePayload = {
  idempotencyKey: "digest:account-1:library-ai:digest-job-1:v0",
  accountId: "account-1",
  libraryId: "library-ai",
  jobId: "digest-job-1",
  baseRevision: 0,
  currentRevision: 0,
  nodes: [{ id: "ai", title: "AI Infra", additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } }],
  documents: {},
  conversationTags: { conversation: [] },
  importantNodeIds: [],
  collapsedNodeIds: [],
  candidates: [candidate],
  decisions: { "create-paged": "accept" },
  editedSummaries: {},
};

const requestFor = (payload: unknown) => new Request("http://localhost/api/knowledge-digests/commit", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});

test("digest commit replays the same idempotent result and rejects key reuse with different content", async () => {
  const first = await POST(requestFor(basePayload));
  const firstBody = await first.json() as { replayed: boolean; afterRevision: number; result: { nodes: unknown[] } };
  assert.equal(first.status, 200, JSON.stringify(firstBody));
  assert.equal(firstBody.replayed, false);
  assert.equal(firstBody.afterRevision, 1);
  assert.equal(firstBody.result.nodes.length, 2);

  const replay = await POST(requestFor(basePayload));
  assert.equal(replay.status, 200);
  const replayBody = await replay.json() as { replayed: boolean; result: { nodes: unknown[] } };
  assert.equal(replayBody.replayed, true);
  assert.equal(replay.headers.get("x-idempotent-replay"), "true");
  assert.equal(replayBody.result.nodes.length, 2);

  const conflict = await POST(requestFor({ ...basePayload, editedSummaries: { "create-paged": "不同内容" } }));
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json() as { code: string }).code, "IDEMPOTENCY_KEY_REUSED");
});

test("digest commit rejects a stale graph revision before applying candidates", async () => {
  const response = await POST(requestFor({
    ...basePayload,
    idempotencyKey: "digest:account-1:library-ai:digest-job-2:v0",
    jobId: "digest-job-2",
    currentRevision: 1,
  }));
  assert.equal(response.status, 409);
  assert.equal((await response.json() as { code: string }).code, "REVISION_CONFLICT");
});

