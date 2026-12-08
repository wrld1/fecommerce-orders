import { eq } from "drizzle-orm";

import { db } from "../../db/index.js";
import {
  customers,
  type Customer,
  type DiscountCoupon,
} from "../../db/schema.js";

export type CustomerDto = ReturnType<typeof toCustomerDto>;
export type CustomerSettings = Partial<
  Pick<Customer, "deliveryCountry" | "orderCurrency">
>;

const toCouponDto = (c: DiscountCoupon) => ({
  code: c.code,
  expired: c.expired,
  discountPercentage: c.discountPercentage,
  category: c.category,
});

const toCustomerDto = ({
  createdAt,
  updatedAt,
  discountCoupons,
  ...customer
}: Customer & { discountCoupons: DiscountCoupon[] }) => ({
  ...customer,
  discountCoupons: discountCoupons.map(toCouponDto),
});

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
