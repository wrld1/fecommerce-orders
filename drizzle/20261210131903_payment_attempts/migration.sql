CREATE TYPE "payment_outcome" AS ENUM('succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"outcome" "payment_outcome" NOT NULL,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_order_idempotency" UNIQUE("order_id","idempotency_key")
);
--> statement-breakpoint
CREATE INDEX "payment_attempts_order_created" ON "payment_attempts" ("order_id","created_at");--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;