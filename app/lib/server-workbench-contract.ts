const maximumSnapshotBytes = 4 * 1024 * 1024;
const identifierPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

export type SnapshotWriteRequest = { libraryId: string; baseRevision: number; idempotencyKey: string; snapshot: Record<string, unknown> };
export type StoredSnapshotState = { revision: number; snapshotSha256: string };
export type StoredIdempotencyState = { requestSha256: string; resultingRevision: number; responseJson: string };
export type SnapshotWritePlan =
  | { kind: "commit"; nextRevision: number }
  | { kind: "replay"; revision: number; responseJson: string }
  | { kind: "version_conflict"; currentRevision: number }
  | { kind: "idempotency_conflict" };

export class SnapshotRequestError extends Error {
  readonly code: "INVALID_REQUEST" | "SNAPSHOT_TOO_LARGE";

  constructor(code: "INVALID_REQUEST" | "SNAPSHOT_TOO_LARGE", message: string) {
    super(message);
    this.code = code;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function normalizeSnapshotWriteRequest(value: unknown): SnapshotWriteRequest {
  if (!isRecord(value)) throw new SnapshotRequestError("INVALID_REQUEST", "请求体必须是对象。");
  const libraryId = typeof value.libraryId === "string" ? value.libraryId.trim() : "";
  const idempotencyKey = typeof value.idempotencyKey === "string" ? value.idempotencyKey.trim() : "";
  const baseRevision = value.baseRevision;
  if (!identifierPattern.test(libraryId)) throw new SnapshotRequestError("INVALID_REQUEST", "知识库 ID 格式无效。");
  if (!identifierPattern.test(idempotencyKey)) throw new SnapshotRequestError("INVALID_REQUEST", "幂等键格式无效。");
  if (!Number.isSafeInteger(baseRevision) || Number(baseRevision) < 0) throw new SnapshotRequestError("INVALID_REQUEST", "基础版本必须是非负整数。");
  if (!isRecord(value.snapshot)) throw new SnapshotRequestError("INVALID_REQUEST", "知识库快照必须是对象。");
  const serialized = JSON.stringify(value.snapshot);
  if (new TextEncoder().encode(serialized).byteLength > maximumSnapshotBytes) throw new SnapshotRequestError("SNAPSHOT_TOO_LARGE", "知识库快照超过 4 MB，请先清理大型内容或拆分知识库。");
  return { libraryId, baseRevision: Number(baseRevision), idempotencyKey, snapshot: value.snapshot };
}

export async function sha256Json(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function planSnapshotWrite(input: { current: StoredSnapshotState | null; existingIdempotency: StoredIdempotencyState | null; baseRevision: number; requestSha256: string }): SnapshotWritePlan {
  if (input.existingIdempotency) {
    return input.existingIdempotency.requestSha256 === input.requestSha256
      ? { kind: "replay", revision: input.existingIdempotency.resultingRevision, responseJson: input.existingIdempotency.responseJson }
      : { kind: "idempotency_conflict" };
  }
  const currentRevision = input.current?.revision ?? 0;
  if (input.baseRevision !== currentRevision) return { kind: "version_conflict", currentRevision };
  return { kind: "commit", nextRevision: currentRevision + 1 };
}

export const snapshotWriteLimits = { maximumSnapshotBytes } as const;
