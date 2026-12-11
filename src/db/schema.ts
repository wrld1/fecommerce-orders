import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  snakeCase,
  text,
  uuid,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const countryEnum = pgEnum("country", ["GB", "IE"]);
export const currencyEnum = pgEnum("currency", ["GBP", "EUR"]);
export const categoryEnum = pgEnum("product_category", [
  "furniture",
  "electronics",
]);

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const customers = snakeCase.table(
  "customers",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    email: text().notNull().unique(),
    deliveryCountry: countryEnum().notNull(),
    orderCurrency: currencyEnum().notNull(),
    completedOrdersCount: integer().notNull().default(0),
    abandonedOrdersCount: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [
    check("customers_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check(
      "customers_completed_orders_non_negative",
      sql`${t.completedOrdersCount} >= 0`,
    ),
    check(
      "customers_abandoned_orders_non_negative",
      sql`${t.abandonedOrdersCount} >= 0`,
    ),
  ],
);

export const discountCoupons = snakeCase.table(
  "discount_coupons",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    code: text().notNull(),
    expired: boolean().notNull().default(false),
    discountPercentage: integer().notNull(),
    category: categoryEnum(),
    ...timestamps,
  },
  (t) => [
    unique("discount_coupons_customer_code").on(t.customerId, t.code),
    check(
      "discount_coupons_percentage_range",
      sql`${t.discountPercentage} > 0 AND ${t.discountPercentage} <= 100`,
    ),
  ],
);

export const products = snakeCase.table(
  "products",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    shortDescription: text().notNull(),
    inStock: integer().notNull().default(0),
    allowSellingWhenOutOfStock: boolean().notNull().default(false),
    category: categoryEnum(),
    priceGbpMinor: integer(),
    priceEurMinor: integer(),
    ...timestamps,
  },
  (t) => [
    check("products_price_gbp_non_negative", sql`${t.priceGbpMinor} >= 0`),
    check("products_price_eur_non_negative", sql`${t.priceEurMinor} >= 0`),
  ],
);

export const orderStatusEnum = pgEnum("order_status", [
  "awaiting_payment",
  "confirmed",
  "cancelled",
  "refunded",
]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "paid",
  "expired",
  "refund_pending",
  "refunded",
  "refund_failed",
]);

export const orders = snakeCase.table(
  "orders",
  {
    id: uuid().primaryKey().defaultRandom(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    currency: currencyEnum().notNull(),
    deliveryCountry: countryEnum().notNull(),
    vatRateBps: integer().notNull(),
    couponCode: text(),
    discountPercentage: integer(),
    subtotalMinor: integer().notNull(),
    discountMinor: integer().notNull(),
    vatMinor: integer().notNull(),
    totalMinor: integer().notNull(),
    orderStatus: orderStatusEnum().notNull().default("awaiting_payment"),
    paymentStatus: paymentStatusEnum().notNull().default("pending"),
    refundIdempotencyKey: text(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [
    index("orders_customer_created").on(t.customerId, t.createdAt),
    index("orders_pending_expires_at")
      .on(t.expiresAt)
      .where(sql`${t.paymentStatus} = 'pending'`),
  ],
);

export const orderLines = snakeCase.table(
  "order_lines",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid()
      .notNull()
      .references(() => products.id),
    productName: text().notNull(),
    category: categoryEnum(),
    quantity: integer().notNull(),
    unitPriceMinor: integer().notNull(),
    netMinor: integer().notNull(),
    discountMinor: integer().notNull(),
    vatMinor: integer().notNull(),
    totalMinor: integer().notNull(),
  },
  (t) => [
    unique("order_lines_order_product").on(t.orderId, t.productId),
    check("order_lines_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

export const paymentOutcomeEnum = pgEnum("payment_outcome", [
  "succeeded",
  "failed",
]);

export const paymentAttempts = snakeCase.table(
  "payment_attempts",
  {
    id: uuid().primaryKey().defaultRandom(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    outcome: paymentOutcomeEnum().notNull(),
    idempotencyKey: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("payment_attempts_order_idempotency").on(
      t.orderId,
      t.idempotencyKey,
    ),
    index("payment_attempts_order_created").on(t.orderId, t.createdAt),
  ],
);

export const outboxEventTypeEnum = pgEnum("outbox_event_type", [
  "order_confirmation_email",
  "order_refund_requested",
]);

export const emailNotificationTypeEnum = pgEnum("email_notification_type", [
  "order_confirmation",
]);

export const emailNotificationStatusEnum = pgEnum("email_notification_status", [
  "pending",
  "sending",
  "sent",
  "dead_letter",
]);

export const outboxEvents = snakeCase.table(
  "outbox_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    eventType: outboxEventTypeEnum().notNull(),
    aggregateId: uuid().notNull(),
    dedupeKey: text().notNull().unique(),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    attempts: integer().notNull().default(0),
    lastError: text(),
    publishedAt: timestamp({ withTimezone: true }),
    failedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outbox_events_unpublished_created")
      .on(t.createdAt)
      .where(sql`${t.publishedAt} IS NULL AND ${t.failedAt} IS NULL`),
  ],
);

export const emailNotifications = snakeCase.table(
  "email_notifications",
  {
    id: uuid().primaryKey().defaultRandom(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    type: emailNotificationTypeEnum().notNull(),
    recipientEmail: text().notNull(),
    subject: text().notNull(),
    body: text().notNull(),
    status: emailNotificationStatusEnum().notNull().default("pending"),
    attempts: integer().notNull().default(0),
    lastError: text(),
    sentAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("email_notifications_order_type").on(t.orderId, t.type),
    index("email_notifications_status_created").on(t.status, t.createdAt),
  ],
);

export type Customer = typeof customers.$inferSelect;
export type DiscountCoupon = typeof discountCoupons.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderLine = typeof orderLines.$inferSelect;
export type PaymentAttempt = typeof paymentAttempts.$inferSelect;
export type OutboxEvent = typeof outboxEvents.$inferSelect;
export type EmailNotification = typeof emailNotifications.$inferSelect;
