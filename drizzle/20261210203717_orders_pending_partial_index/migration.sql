DROP INDEX "orders_payment_status_expires";--> statement-breakpoint
CREATE INDEX "orders_pending_expires_at" ON "orders" ("expires_at") WHERE "payment_status" = 'pending';