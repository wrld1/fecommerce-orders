import { eq, sql } from "drizzle-orm";

import { db, type Tx } from "../../db/index.js";
import { customers } from "../../db/schema.js";
import type { CustomerSettings } from "./types/customers.types.js";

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

export async function incrementCompletedOrders(tx: Tx, customerId: string) {
  await tx
    .update(customers)
    .set({ completedOrdersCount: sql`${customers.completedOrdersCount} + 1` })
    .where(eq(customers.id, customerId));
}

export async function decrementCompletedOrders(tx: Tx, customerId: string) {
  await tx
    .update(customers)
    .set({
      completedOrdersCount: sql`GREATEST(${customers.completedOrdersCount} - 1, 0)`,
    })
    .where(eq(customers.id, customerId));
}

export async function incrementAbandonedOrders(
  tx: Tx,
  counts: { customerId: string; count: number }[],
) {
  const sorted = [...counts].sort((a, b) =>
    a.customerId.localeCompare(b.customerId),
  );
  for (const { customerId, count } of sorted) {
    await tx
      .update(customers)
      .set({
        abandonedOrdersCount: sql`${customers.abandonedOrdersCount} + ${count}`,
      })
      .where(eq(customers.id, customerId));
  }
}
