import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL("../drizzle-postgres/0000_wealthy_mantis.sql", import.meta.url);

test("PostgreSQL migration preserves ownership and idempotency constraints", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  for (const table of [
    "users",
    "knowledge_libraries",
    "knowledge_library_versions",
    "idempotency_records",
    "audit_events",
    "rate_limit_buckets",
  ]) assert.match(sql, new RegExp(`CREATE TABLE "${table}"`));

  assert.match(sql, /PRIMARY KEY\("owner_id","id"\)/);
  assert.match(sql, /knowledge_library_versions_library_fk/);
  assert.match(sql, /idempotency_records_library_fk/);
  assert.match(sql, /knowledge_library_versions_operation_unique/);
  assert.match(sql, /snapshot_json" jsonb NOT NULL/);
  assert.doesNotMatch(sql, /cloudflare|D1_BINDING/i);
});
