import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSnapshotWriteRequest, planSnapshotWrite, sha256Json, snapshotWriteLimits, SnapshotRequestError } from "../app/lib/server-workbench-contract.ts";

test("normalizes a bounded snapshot write and produces a stable hash", async () => {
  const request = normalizeSnapshotWriteRequest({ libraryId: "library-ai", baseRevision: 3, idempotencyKey: "digest:job-1", snapshot: { nodes: [{ id: "ai" }] } });
  assert.equal(request.baseRevision, 3);
  assert.equal(await sha256Json(request), await sha256Json(request));
});

test("rejects malformed identifiers, revisions and oversized snapshots", () => {
  assert.throws(() => normalizeSnapshotWriteRequest({ libraryId: "../escape", baseRevision: 0, idempotencyKey: "write-1", snapshot: {} }), SnapshotRequestError);
  assert.throws(() => normalizeSnapshotWriteRequest({ libraryId: "library-ai", baseRevision: -1, idempotencyKey: "write-1", snapshot: {} }), SnapshotRequestError);
  assert.throws(() => normalizeSnapshotWriteRequest({ libraryId: "library-ai", baseRevision: 0, idempotencyKey: "write-1", snapshot: { content: "x".repeat(snapshotWriteLimits.maximumSnapshotBytes) } }), (error: unknown) => error instanceof SnapshotRequestError && error.code === "SNAPSHOT_TOO_LARGE");
});

test("plans optimistic commits and rejects stale writers", () => {
  assert.deepEqual(planSnapshotWrite({ current: { revision: 4, snapshotSha256: "old" }, existingIdempotency: null, baseRevision: 4, requestSha256: "new" }), { kind: "commit", nextRevision: 5 });
  assert.deepEqual(planSnapshotWrite({ current: { revision: 5, snapshotSha256: "newer" }, existingIdempotency: null, baseRevision: 4, requestSha256: "new" }), { kind: "version_conflict", currentRevision: 5 });
});

test("replays the same idempotent request and rejects key reuse with different content", () => {
  const existing = { requestSha256: "same", resultingRevision: 8, responseJson: "{\"revision\":8}" };
  assert.deepEqual(planSnapshotWrite({ current: { revision: 8, snapshotSha256: "snapshot" }, existingIdempotency: existing, baseRevision: 7, requestSha256: "same" }), { kind: "replay", revision: 8, responseJson: existing.responseJson });
  assert.deepEqual(planSnapshotWrite({ current: { revision: 8, snapshotSha256: "snapshot" }, existingIdempotency: existing, baseRevision: 8, requestSha256: "different" }), { kind: "idempotency_conflict" });
});
