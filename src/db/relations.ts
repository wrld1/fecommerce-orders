import { defineRelations } from "drizzle-orm";

import * as schema from "./schema.js";

export const relations = defineRelations(schema, (r) => ({
  customers: {
    discountCoupons: r.many.discountCoupons(),
  },
  discountCoupons: {
    customer: r.one.customers({
      from: r.discountCoupons.customerId,
      to: r.customers.id,
      optional: false,
    }),
  },
  orders: {
    customer: r.one.customers({
      from: r.orders.customerId,
      to: r.customers.id,
      optional: false,
    }),
    lines: r.many.orderLines(),
    paymentAttempts: r.many.paymentAttempts(),
  },
  orderLines: {
    order: r.one.orders({
      from: r.orderLines.orderId,
      to: r.orders.id,
      optional: false,
    }),
  },
  paymentAttempts: {
    order: r.one.orders({
      from: r.paymentAttempts.orderId,
      to: r.orders.id,
      optional: false,
    }),
  },
}));
