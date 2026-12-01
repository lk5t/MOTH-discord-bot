CREATE TABLE "member_pulls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_guild_id" text NOT NULL,
	"source_name" text,
	"target_guild_id" text NOT NULL,
	"target_name" text,
	"actor_id" text,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"already" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"revoked" integer DEFAULT 0 NOT NULL,
	"roles_restored" integer DEFAULT 0 NOT NULL,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "member_backups" ADD COLUMN "role_names" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "member_backups" ADD COLUMN "nickname" text;--> statement-breakpoint
ALTER TABLE "member_backups" ADD COLUMN "avatar" text;--> statement-breakpoint
ALTER TABLE "member_backups" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "member_pulls_target" ON "member_pulls" USING btree ("target_guild_id","started_at");--> statement-breakpoint
CREATE INDEX "member_pulls_source" ON "member_pulls" USING btree ("source_guild_id");