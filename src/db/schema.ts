import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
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

export type Customer = typeof customers.$inferSelect;
export type DiscountCoupon = typeof discountCoupons.$inferSelect;
export type Product = typeof products.$inferSelect;
