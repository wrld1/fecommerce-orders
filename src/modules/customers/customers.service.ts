import { eq } from "drizzle-orm";

import { db } from "../../db/index.js";
import { customers, type Customer } from "../../db/schema.js";
import { toCustomerDto, type CustomerDto } from "./dto/customers.dto.js";

export type CustomerSettings = Partial<
  Pick<Customer, "deliveryCountry" | "orderCurrency">
>;

const withCoupons = {
  discountCoupons: { orderBy: { code: "asc" } },
} as const;

export async function listCustomers(): Promise<CustomerDto[]> {
  const rows = await db.query.customers.findMany({
    orderBy: { name: "asc" },
    with: withCoupons,
  });
  return rows.map(toCustomerDto);
}

export async function getCustomer(id: string): Promise<CustomerDto | null> {
  const row = await db.query.customers.findFirst({
    where: { id },
    with: withCoupons,
  });
  return row ? toCustomerDto(row) : null;
}

export async function findCustomerByEmail(
  email: string,
): Promise<CustomerDto | null> {
  const row = await db.query.customers.findFirst({
    where: { email: email.trim().toLowerCase() },
    with: withCoupons,
  });
  return row ? toCustomerDto(row) : null;
}

export async function updateCustomerSettings(
  id: string,
  settings: CustomerSettings,
): Promise<CustomerDto | null> {
  const [updated] = await db
    .update(customers)
    .set(settings)
    .where(eq(customers.id, id))
    .returning({ id: customers.id });
  return updated ? getCustomer(id) : null;
}
