import { applyDigestCandidates, type DigestApplyInput, type DigestApplyResult } from "../../../lib/conversation-digestion.ts";
import { guardDemoRequest } from "../../../lib/demo-auth.ts";

type CommitRequest = DigestApplyInput & {
  idempotencyKey?: string;
  accountId?: string;
  libraryId?: string;
  jobId?: string;
  baseRevision?: number;
  currentRevision?: number;
};

type CommitResponse = {
  jobId: string;
  beforeRevision: number;
  afterRevision: number;
  replayed: boolean;
  result: DigestApplyResult;
};

type RegistryEntry = { fingerprint: string; response: CommitResponse; createdAt: number };
const commitRegistry = new Map<string, RegistryEntry>();
const MAX_REGISTRY_ENTRIES = 500;

const errorResponse = (error: string, status: number, code: string) => Response.json({ error, code }, { status, headers: { "cache-control": "no-store" } });
const readId = (value: unknown, max = 180) => typeof value === "string" ? value.trim().slice(0, max) : "";

const pruneRegistry = () => {
  if (commitRegistry.size < MAX_REGISTRY_ENTRIES) return;
  const oldest = [...commitRegistry.entries()].sort((left, right) => left[1].createdAt - right[1].createdAt).slice(0, Math.ceil(MAX_REGISTRY_ENTRIES / 5));
  oldest.forEach(([key]) => commitRegistry.delete(key));
};

const fingerprintBody = async (body: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

export async function POST(request: Request) {
  const accessError = await guardDemoRequest(request);
  if (accessError) return accessError;
  const rawBody = await request.text();
  if (rawBody.length > 2_000_000) return errorResponse("提交内容超过安全范围。", 413, "COMMIT_TOO_LARGE");

  let payload: CommitRequest;
  try { payload = JSON.parse(rawBody) as CommitRequest; }
  catch { return errorResponse("请求格式不正确。", 400, "INVALID_REQUEST"); }

  const idempotencyKey = readId(payload.idempotencyKey, 320);
  const accountId = readId(payload.accountId);
  const libraryId = readId(payload.libraryId);
  const jobId = readId(payload.jobId);
  if (!idempotencyKey || !accountId || !libraryId || !jobId) return errorResponse("缺少提交幂等标识。", 400, "IDEMPOTENCY_KEY_REQUIRED");
  if (typeof payload.baseRevision !== "number" || typeof payload.currentRevision !== "number" || !Number.isInteger(payload.baseRevision) || !Number.isInteger(payload.currentRevision)) return errorResponse("图谱版本无效。", 400, "REVISION_REQUIRED");
  if (payload.baseRevision !== payload.currentRevision) return errorResponse("候选生成后图谱已变化，请重新提炼。", 409, "REVISION_CONFLICT");
  if (!Array.isArray(payload.nodes) || !payload.documents || typeof payload.documents !== "object" || !payload.conversationTags || typeof payload.conversationTags !== "object" || !Array.isArray(payload.candidates) || !payload.decisions || typeof payload.decisions !== "object") {
    return errorResponse("提交内容缺少图谱、候选或审核结果。", 400, "INVALID_COMMIT_PAYLOAD");
  }

  const expectedKey = `digest:${accountId}:${libraryId}:${jobId}:v${payload.baseRevision}`;
  if (idempotencyKey !== expectedKey) return errorResponse("提交幂等标识与任务不匹配。", 400, "IDEMPOTENCY_KEY_MISMATCH");
  const fingerprint = await fingerprintBody(rawBody);
  const existing = commitRegistry.get(idempotencyKey);
  if (existing) {
    if (existing.fingerprint !== fingerprint) return errorResponse("同一任务被用于不同的提交内容。", 409, "IDEMPOTENCY_KEY_REUSED");
    return Response.json({ ...existing.response, replayed: true }, { headers: { "cache-control": "no-store", "x-idempotent-replay": "true" } });
  }

  try {
    const result = applyDigestCandidates({
      nodes: payload.nodes,
      documents: payload.documents,
      conversationTags: payload.conversationTags,
      importantNodeIds: Array.isArray(payload.importantNodeIds) ? payload.importantNodeIds : [],
      collapsedNodeIds: Array.isArray(payload.collapsedNodeIds) ? payload.collapsedNodeIds : [],
      candidates: payload.candidates,
      decisions: payload.decisions,
      editedSummaries: payload.editedSummaries,
      editedNodeTitles: payload.editedNodeTitles,
    });
    const response: CommitResponse = {
      jobId,
      beforeRevision: payload.baseRevision,
      afterRevision: payload.baseRevision + 1,
      replayed: false,
      result,
    };
    pruneRegistry();
    commitRegistry.set(idempotencyKey, { fingerprint, response, createdAt: Date.now() });
    return Response.json(response, { headers: { "cache-control": "no-store", "x-idempotent-replay": "false" } });
  } catch {
    return errorResponse("提交前校验发现关系冲突或循环，请重新生成候选。", 409, "COMMIT_VALIDATION_FAILED");
  }
}

