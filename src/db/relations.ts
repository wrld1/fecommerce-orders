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
}));
