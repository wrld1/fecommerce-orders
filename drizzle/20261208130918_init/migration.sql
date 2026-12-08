CREATE TYPE "product_category" AS ENUM('furniture', 'electronics');--> statement-breakpoint
CREATE TYPE "country" AS ENUM('GB', 'IE');--> statement-breakpoint
CREATE TYPE "currency" AS ENUM('GBP', 'EUR');--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"delivery_country" "country" NOT NULL,
	"order_currency" "currency" NOT NULL,
	"completed_orders_count" integer DEFAULT 0 NOT NULL,
	"abandoned_orders_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_email_lowercase" CHECK ("email" = lower("email")),
	CONSTRAINT "customers_completed_orders_non_negative" CHECK ("completed_orders_count" >= 0),
	CONSTRAINT "customers_abandoned_orders_non_negative" CHECK ("abandoned_orders_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "discount_coupons" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "discount_coupons_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"customer_id" uuid NOT NULL,
	"code" text NOT NULL,
	"expired" boolean DEFAULT false NOT NULL,
	"discount_percentage" integer NOT NULL,
	"category" "product_category",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_coupons_customer_code" UNIQUE("customer_id","code"),
	CONSTRAINT "discount_coupons_percentage_range" CHECK ("discount_percentage" > 0 AND "discount_percentage" <= 100)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"short_description" text NOT NULL,
	"in_stock" integer DEFAULT 0 NOT NULL,
	"allow_selling_when_out_of_stock" boolean DEFAULT false NOT NULL,
	"category" "product_category",
	"price_gbp_minor" integer,
	"price_eur_minor" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_price_gbp_non_negative" CHECK ("price_gbp_minor" >= 0),
	CONSTRAINT "products_price_eur_non_negative" CHECK ("price_eur_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "discount_coupons" ADD CONSTRAINT "discount_coupons_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;