CREATE TABLE "application_forms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"questions" jsonb NOT NULL,
	"review_channel_id" text,
	"panel_channel_id" text,
	"panel_message_id" text,
	"accept_role_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewer_role_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cooldown_days" integer DEFAULT 7 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"form_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"username" text NOT NULL,
	"answers" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewer_id" text,
	"reason" text,
	"message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "feeds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"name" text NOT NULL,
	"image_url" text,
	"channel_id" text NOT NULL,
	"role_id" text,
	"message" text DEFAULT '{title}' NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updates_only" boolean DEFAULT true NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"seen" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"primed" boolean DEFAULT false NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_post_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "modmail_threads" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"messages" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "scheduled_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"name" text NOT NULL,
	"channel_id" text NOT NULL,
	"message" jsonb NOT NULL,
	"cron" text,
	"run_at" timestamp with time zone,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"ping_role_id" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_form_id_application_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."application_forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_forms_guild" ON "application_forms" USING btree ("guild_id");--> statement-breakpoint
CREATE INDEX "applications_guild" ON "applications" USING btree ("guild_id","status");--> statement-breakpoint
CREATE INDEX "applications_user" ON "applications" USING btree ("guild_id","user_id");--> statement-breakpoint
CREATE INDEX "feeds_guild" ON "feeds" USING btree ("guild_id");--> statement-breakpoint
CREATE INDEX "modmail_user" ON "modmail_threads" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "modmail_thread" ON "modmail_threads" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "scheduled_posts_guild" ON "scheduled_posts" USING btree ("guild_id");