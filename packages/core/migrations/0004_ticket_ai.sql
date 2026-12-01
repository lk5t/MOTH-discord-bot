CREATE TABLE "knowledge" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"ticket_number" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "ai_state" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "ai_replies" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "knowledge_guild" ON "knowledge" USING btree ("guild_id");