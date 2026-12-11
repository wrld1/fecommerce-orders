ALTER TYPE "email_notification_status" ADD VALUE 'sending' BEFORE 'sent';--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
DROP INDEX "outbox_events_unpublished_created";--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_created" ON "outbox_events" ("created_at") WHERE "published_at" IS NULL AND "failed_at" IS NULL;