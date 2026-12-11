CREATE TYPE "email_notification_status" AS ENUM('pending', 'sent', 'dead_letter');--> statement-breakpoint
CREATE TYPE "email_notification_type" AS ENUM('order_confirmation');--> statement-breakpoint
CREATE TYPE "outbox_event_type" AS ENUM('order_confirmation_email', 'order_refund_requested');--> statement-breakpoint
CREATE TABLE "email_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"type" "email_notification_type" NOT NULL,
	"recipient_email" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" "email_notification_status" DEFAULT 'pending'::"email_notification_status" NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_notifications_order_type" UNIQUE("order_id","type")
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_type" "outbox_event_type" NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL UNIQUE,
	"payload" jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refund_idempotency_key" text;--> statement-breakpoint
CREATE INDEX "email_notifications_status_created" ON "email_notifications" ("status","created_at");--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_created" ON "outbox_events" ("created_at") WHERE "published_at" IS NULL;--> statement-breakpoint
ALTER TABLE "email_notifications" ADD CONSTRAINT "email_notifications_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;