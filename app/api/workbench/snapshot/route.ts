import { ensureServerUser, commitOwnedLibrary, readIdempotency, readOwnedLibrary } from "../../../../db/workbench-store";
import { readServerIdentity } from "../../../lib/server-auth";
import { normalizeSnapshotWriteRequest, planSnapshotWrite, sha256Json, SnapshotRequestError } from "../../../lib/server-workbench-contract";

const noStoreHeaders = { "cache-control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStoreHeaders });

const databaseError = (error: unknown) => error instanceof Error && error.message.includes("D1_BINDING_UNAVAILABLE")
  ? json({ error: "服务端数据存储尚未绑定。", code: "SERVER_STORAGE_UNAVAILABLE" }, 503)
  : json({ error: "服务端数据暂时不可用。", code: "SERVER_STORAGE_ERROR" }, 503);

export async function GET(request: Request) {
  const identity = await readServerIdentity(request);
  if (!identity) return json({ error: "请先登录后再同步数据。", code: "AUTH_REQUIRED" }, 401);
  const libraryId = new URL(request.url).searchParams.get("libraryId")?.trim() ?? "";
  if (!libraryId) return json({ error: "缺少知识库 ID。", code: "INVALID_REQUEST" }, 400);
  try {
    await ensureServerUser(identity);
    const library = await readOwnedLibrary(identity.id, libraryId);
    if (!library) return json({ error: "知识库不存在。", code: "NOT_FOUND" }, 404);
    return json({ libraryId: library.id, name: library.name, description: library.description, revision: library.revision, snapshotSha256: library.snapshot_sha256, snapshot: JSON.parse(library.snapshot_json), updatedAt: library.updated_at });
  } catch (error) { return databaseError(error); }
}

export async function PUT(request: Request) {
  const identity = await readServerIdentity(request);
  if (!identity) return json({ error: "请先登录后再同步数据。", code: "AUTH_REQUIRED" }, 401);
  let writeRequest;
  try { writeRequest = normalizeSnapshotWriteRequest(await request.json()); }
  catch (error) {
    if (error instanceof SnapshotRequestError) return json({ error: error.message, code: error.code }, error.code === "SNAPSHOT_TOO_LARGE" ? 413 : 400);
    return json({ error: "请求体不是有效 JSON。", code: "INVALID_REQUEST" }, 400);
  }
  try {
    await ensureServerUser(identity);
    const requestSha256 = await sha256Json(writeRequest);
    const snapshotSha256 = await sha256Json(writeRequest.snapshot);
    const [current, existing] = await Promise.all([
      readOwnedLibrary(identity.id, writeRequest.libraryId),
      readIdempotency(identity.id, writeRequest.libraryId, writeRequest.idempotencyKey),
    ]);
    const plan = planSnapshotWrite({
      current: current ? { revision: current.revision, snapshotSha256: current.snapshot_sha256 } : null,
      existingIdempotency: existing ? { requestSha256: existing.request_sha256, resultingRevision: existing.resulting_revision, responseJson: existing.response_json } : null,
      baseRevision: writeRequest.baseRevision,
      requestSha256,
    });
    if (plan.kind === "replay") return json({ ...JSON.parse(plan.responseJson), replayed: true });
    if (plan.kind === "version_conflict") return json({ error: "知识库已在其他位置更新，请刷新后重试。", code: "VERSION_CONFLICT", currentRevision: plan.currentRevision }, 409);
    if (plan.kind === "idempotency_conflict") return json({ error: "同一幂等键不能用于不同内容。", code: "IDEMPOTENCY_CONFLICT" }, 409);
    const response = { libraryId: writeRequest.libraryId, revision: plan.nextRevision, snapshotSha256, replayed: false };
    try {
      await commitOwnedLibrary({ identity, request: writeRequest, requestSha256, snapshotSha256, nextRevision: plan.nextRevision, responseJson: JSON.stringify(response) });
    } catch (commitError) {
      const raced = await readIdempotency(identity.id, writeRequest.libraryId, writeRequest.idempotencyKey).catch(() => null);
      if (raced?.request_sha256 === requestSha256) return json({ ...JSON.parse(raced.response_json), replayed: true });
      const latest = await readOwnedLibrary(identity.id, writeRequest.libraryId).catch(() => null);
      if (latest && latest.revision !== writeRequest.baseRevision) return json({ error: "知识库已在其他位置更新，请刷新后重试。", code: "VERSION_CONFLICT", currentRevision: latest.revision }, 409);
      throw commitError;
    }
    return json(response, current ? 200 : 201);
  } catch (error) { return databaseError(error); }
}

