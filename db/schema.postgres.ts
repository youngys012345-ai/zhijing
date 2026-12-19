import { bigint, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  authSubject: text("auth_subject").notNull().unique(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [uniqueIndex("users_email_unique").on(table.email)]);

export const knowledgeLibraries = pgTable("knowledge_libraries", {
  id: text("id").notNull(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  revision: integer("revision").notNull().default(0),
  snapshotJson: jsonb("snapshot_json").notNull(),
  snapshotSha256: text("snapshot_sha256").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.id] }),
  index("knowledge_libraries_owner_updated_idx").on(table.ownerId, table.updatedAt),
]);

export const knowledgeLibraryVersions = pgTable("knowledge_library_versions", {
  ownerId: text("owner_id").notNull(),
  libraryId: text("library_id").notNull(),
  revision: integer("revision").notNull(),
  snapshotJson: jsonb("snapshot_json").notNull(),
  snapshotSha256: text("snapshot_sha256").notNull(),
  operationKey: text("operation_key").notNull(),
  createdAt: createdAt(),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.libraryId, table.revision] }),
  uniqueIndex("knowledge_library_versions_operation_unique").on(table.ownerId, table.libraryId, table.operationKey),
  foreignKey({
    columns: [table.ownerId, table.libraryId],
    foreignColumns: [knowledgeLibraries.ownerId, knowledgeLibraries.id],
    name: "knowledge_library_versions_library_fk",
  }).onDelete("cascade"),
]);

export const idempotencyRecords = pgTable("idempotency_records", {
  ownerId: text("owner_id").notNull(),
  libraryId: text("library_id").notNull(),
  operationKey: text("operation_key").notNull(),
  requestSha256: text("request_sha256").notNull(),
  responseJson: jsonb("response_json").notNull(),
  resultingRevision: integer("resulting_revision").notNull(),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.libraryId, table.operationKey] }),
  foreignKey({
    columns: [table.ownerId, table.libraryId],
    foreignColumns: [knowledgeLibraries.ownerId, knowledgeLibraries.id],
    name: "idempotency_records_library_fk",
  }).onDelete("cascade"),
  index("idempotency_records_expiry_idx").on(table.expiresAt),
]);

export const auditEvents = pgTable("audit_events", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  libraryId: text("library_id"),
  eventType: text("event_type").notNull(),
  fromRevision: integer("from_revision"),
  toRevision: integer("to_revision"),
  requestId: text("request_id"),
  metadataJson: jsonb("metadata_json").notNull().default({}),
  createdAt: createdAt(),
}, (table) => [
  index("audit_events_owner_created_idx").on(table.ownerId, table.createdAt),
  index("audit_events_library_created_idx").on(table.libraryId, table.createdAt),
]);

export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  subjectId: text("subject_id").notNull(),
  route: text("route").notNull(),
  windowStartedAt: bigint("window_started_at", { mode: "number" }).notNull(),
  requestCount: integer("request_count").notNull().default(0),
  tokenCount: bigint("token_count", { mode: "number" }).notNull().default(0),
  updatedAt: updatedAt(),
}, (table) => [
  primaryKey({ columns: [table.subjectId, table.route, table.windowStartedAt] }),
  index("rate_limit_buckets_window_idx").on(table.windowStartedAt),
]);
