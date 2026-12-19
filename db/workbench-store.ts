import type { ServerIdentity } from "../app/lib/server-auth";
import type { SnapshotWriteRequest } from "../app/lib/server-workbench-contract";

type LibraryRow = { id: string; owner_id: string; name: string; description: string; revision: number; snapshot_json: string; snapshot_sha256: string; updated_at: string };
type IdempotencyRow = { request_sha256: string; response_json: string; resulting_revision: number };

const database = async () => {
  try {
    const { env } = await import("cloudflare:workers");
    if (!env.DB) throw new Error("D1_BINDING_UNAVAILABLE");
    return env.DB;
  } catch (error) {
    if (error instanceof Error && error.message === "D1_BINDING_UNAVAILABLE") throw error;
    throw new Error("D1_BINDING_UNAVAILABLE", { cause: error });
  }
};

export async function ensureServerUser(identity: ServerIdentity) {
  const db = await database();
  await db.prepare(`
    INSERT INTO users (id, auth_subject, email, display_name, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(auth_subject) DO UPDATE SET
      email = excluded.email,
      display_name = excluded.display_name,
      updated_at = CURRENT_TIMESTAMP
  `).bind(identity.id, identity.subject, identity.email, identity.displayName).run();
}

export async function readOwnedLibrary(ownerId: string, libraryId: string) {
  const db = await database();
  return db.prepare(`
    SELECT id, owner_id, name, description, revision, snapshot_json, snapshot_sha256, updated_at
    FROM knowledge_libraries WHERE owner_id = ? AND id = ? LIMIT 1
  `).bind(ownerId, libraryId).first<LibraryRow>();
}

export async function readIdempotency(ownerId: string, libraryId: string, operationKey: string) {
  const db = await database();
  return db.prepare(`
    SELECT request_sha256, response_json, resulting_revision FROM idempotency_records
    WHERE owner_id = ? AND library_id = ? AND operation_key = ? LIMIT 1
  `).bind(ownerId, libraryId, operationKey).first<IdempotencyRow>();
}

export async function commitOwnedLibrary(input: {
  identity: ServerIdentity;
  request: SnapshotWriteRequest;
  requestSha256: string;
  snapshotSha256: string;
  nextRevision: number;
  responseJson: string;
}) {
  const db = await database();
  const snapshotJson = JSON.stringify(input.request.snapshot);
  const name = typeof input.request.snapshot.name === "string" ? input.request.snapshot.name.trim().slice(0, 120) : "未命名知识库";
  const description = typeof input.request.snapshot.description === "string" ? input.request.snapshot.description.trim().slice(0, 1000) : "";
  const common = [input.identity.id, input.request.libraryId] as const;
  const statements = input.nextRevision === 1
    ? [
        db.prepare(`INSERT INTO knowledge_libraries (owner_id, id, name, description, revision, snapshot_json, snapshot_sha256, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, CURRENT_TIMESTAMP)`).bind(...common, name, description, snapshotJson, input.snapshotSha256),
        db.prepare(`INSERT INTO knowledge_library_versions (owner_id, library_id, revision, snapshot_json, snapshot_sha256, operation_key) VALUES (?, ?, 1, ?, ?, ?)`).bind(...common, snapshotJson, input.snapshotSha256, input.request.idempotencyKey),
      ]
    : [
        db.prepare(`INSERT INTO knowledge_library_versions (owner_id, library_id, revision, snapshot_json, snapshot_sha256, operation_key) VALUES (?, ?, ?, ?, ?, ?)`).bind(...common, input.nextRevision, snapshotJson, input.snapshotSha256, input.request.idempotencyKey),
        db.prepare(`UPDATE knowledge_libraries SET name = ?, description = ?, revision = ?, snapshot_json = ?, snapshot_sha256 = ?, updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND id = ? AND revision = ?`).bind(name, description, input.nextRevision, snapshotJson, input.snapshotSha256, ...common, input.request.baseRevision),
      ];
  statements.push(
    db.prepare(`INSERT INTO idempotency_records (owner_id, library_id, operation_key, request_sha256, response_json, resulting_revision) VALUES (?, ?, ?, ?, ?, ?)`).bind(...common, input.request.idempotencyKey, input.requestSha256, input.responseJson, input.nextRevision),
    db.prepare(`INSERT INTO audit_events (id, owner_id, library_id, event_type, from_revision, to_revision, metadata_json) VALUES (?, ?, ?, 'snapshot.commit', ?, ?, ?)`).bind(crypto.randomUUID(), input.identity.id, input.request.libraryId, input.request.baseRevision, input.nextRevision, JSON.stringify({ operationKey: input.request.idempotencyKey, snapshotSha256: input.snapshotSha256 })),
  );
  await db.batch(statements);
}

