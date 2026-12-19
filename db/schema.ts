import { sql } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  authSubject: text("auth_subject").notNull().unique(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("users_email_unique").on(table.email)]);

export const knowledgeLibraries = sqliteTable("knowledge_libraries", {
  id: text("id").notNull(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  revision: integer("revision").notNull().default(0),
  snapshotJson: text("snapshot_json").notNull(),
  snapshotSha256: text("snapshot_sha256").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.id] }),
  index("knowledge_libraries_owner_updated_idx").on(table.ownerId, table.updatedAt),
]);

export const knowledgeLibraryVersions = sqliteTable("knowledge_library_versions", {
  ownerId: text("owner_id").notNull(),
  libraryId: text("library_id").notNull(),
  revision: integer("revision").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  snapshotSha256: text("snapshot_sha256").notNull(),
  operationKey: text("operation_key").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.libraryId, table.revision] }),
  foreignKey({ columns: [table.ownerId, table.libraryId], foreignColumns: [knowledgeLibraries.ownerId, knowledgeLibraries.id] }).onDelete("cascade"),
  uniqueIndex("knowledge_library_versions_operation_unique").on(table.ownerId, table.libraryId, table.operationKey),
]);

export const idempotencyRecords = sqliteTable("idempotency_records", {
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  libraryId: text("library_id").notNull(),
  operationKey: text("operation_key").notNull(),
  requestSha256: text("request_sha256").notNull(),
  responseJson: text("response_json").notNull(),
  resultingRevision: integer("resulting_revision").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  expiresAt: text("expires_at"),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.libraryId, table.operationKey] }),
  foreignKey({ columns: [table.ownerId, table.libraryId], foreignColumns: [knowledgeLibraries.ownerId, knowledgeLibraries.id] }).onDelete("cascade"),
  index("idempotency_records_expiry_idx").on(table.expiresAt),
]);

export const auditEvents = sqliteTable("audit_events", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  libraryId: text("library_id"),
  eventType: text("event_type").notNull(),
  fromRevision: integer("from_revision"),
  toRevision: integer("to_revision"),
  requestId: text("request_id"),
  metadataJson: text("metadata_json").notNull().default("{}"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("audit_events_owner_created_idx").on(table.ownerId, table.createdAt),
  index("audit_events_library_created_idx").on(table.libraryId, table.createdAt),
]);

export const rateLimitBuckets = sqliteTable("rate_limit_buckets", {
  subjectId: text("subject_id").notNull(),
  route: text("route").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  tokenCount: integer("token_count").notNull().default(0),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  primaryKey({ columns: [table.subjectId, table.route, table.windowStartedAt] }),
  index("rate_limit_buckets_window_idx").on(table.windowStartedAt),
]);
