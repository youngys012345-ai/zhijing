CREATE TABLE "audit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"library_id" text,
	"event_type" text NOT NULL,
	"from_revision" integer,
	"to_revision" integer,
	"request_id" text,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_records" (
	"owner_id" text NOT NULL,
	"library_id" text NOT NULL,
	"operation_key" text NOT NULL,
	"request_sha256" text NOT NULL,
	"response_json" jsonb NOT NULL,
	"resulting_revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "idempotency_records_owner_id_library_id_operation_key_pk" PRIMARY KEY("owner_id","library_id","operation_key")
);
--> statement-breakpoint
CREATE TABLE "knowledge_libraries" (
	"id" text NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"snapshot_json" jsonb NOT NULL,
	"snapshot_sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_libraries_owner_id_id_pk" PRIMARY KEY("owner_id","id")
);
--> statement-breakpoint
CREATE TABLE "knowledge_library_versions" (
	"owner_id" text NOT NULL,
	"library_id" text NOT NULL,
	"revision" integer NOT NULL,
	"snapshot_json" jsonb NOT NULL,
	"snapshot_sha256" text NOT NULL,
	"operation_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_library_versions_owner_id_library_id_revision_pk" PRIMARY KEY("owner_id","library_id","revision")
);
--> statement-breakpoint
CREATE TABLE "rate_limit_buckets" (
	"subject_id" text NOT NULL,
	"route" text NOT NULL,
	"window_started_at" bigint NOT NULL,
	"request_count" integer DEFAULT 0 NOT NULL,
	"token_count" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_limit_buckets_subject_id_route_window_started_at_pk" PRIMARY KEY("subject_id","route","window_started_at")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"auth_subject" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_auth_subject_unique" UNIQUE("auth_subject")
);
--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_library_fk" FOREIGN KEY ("owner_id","library_id") REFERENCES "public"."knowledge_libraries"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_libraries" ADD CONSTRAINT "knowledge_libraries_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_library_versions" ADD CONSTRAINT "knowledge_library_versions_library_fk" FOREIGN KEY ("owner_id","library_id") REFERENCES "public"."knowledge_libraries"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_owner_created_idx" ON "audit_events" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_events_library_created_idx" ON "audit_events" USING btree ("library_id","created_at");--> statement-breakpoint
CREATE INDEX "idempotency_records_expiry_idx" ON "idempotency_records" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "knowledge_libraries_owner_updated_idx" ON "knowledge_libraries" USING btree ("owner_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_library_versions_operation_unique" ON "knowledge_library_versions" USING btree ("owner_id","library_id","operation_key");--> statement-breakpoint
CREATE INDEX "rate_limit_buckets_window_idx" ON "rate_limit_buckets" USING btree ("window_started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");