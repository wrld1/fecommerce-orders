import { eq } from "drizzle-orm";

import { db } from "../../db/index.js";
import { customers, type Customer } from "../../db/schema.js";

const customerColumns = {
  columns: { createdAt: false, updatedAt: false },
  with: {
    discountCoupons: {
      columns: {
        code: true,
        expired: true,
        discountPercentage: true,
        category: true,
      },
      orderBy: { code: "asc" },
    },
  },
} as const;

export type CustomerSettings = Partial<
  Pick<Customer, "deliveryCountry" | "orderCurrency">
>;

export async function listCustomers() {
  return db.query.customers.findMany({
    orderBy: { name: "asc" },
    ...customerColumns,
  });
}

export async function getCustomer(id: string) {
  const customer = await db.query.customers.findFirst({
    where: { id },
    ...customerColumns,
  });
  return customer ?? null;
}

export async function findCustomerByEmail(email: string) {
  const customer = await db.query.customers.findFirst({
    where: { email: email.trim().toLowerCase() },
    ...customerColumns,
  });
  return customer ?? null;
}

export async function updateCustomerSettings(
  id: string,
  settings: CustomerSettings,
) {
  const [updated] = await db
    .update(customers)
    .set(settings)
    .where(eq(customers.id, id))
    .returning({ id: customers.id });
  return updated ? getCustomer(id) : null;
}
