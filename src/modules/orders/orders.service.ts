import { db } from "../../db/index.js";
import { orderLines, orders } from "../../db/schema.js";
import { findCustomerByEmail } from "../customers/index.js";
import { findProductsForOrder, reserveStock } from "../products/index.js";
import type { CreateOrderInput } from "./dto/orders.dto.js";
import {
  mergeItems,
  OrderError,
  priceOrder,
  type OrderItemInput,
} from "./orders.pricing.js";

const orderColumns = {
  columns: { customerId: false, updatedAt: false },
  with: {
    customer: { columns: { name: true, email: true } },
    lines: { columns: { id: false, orderId: false }, orderBy: { id: "asc" } },
  },
} as const;

const PAYMENT_TTL_MS = Number(process.env.ORDER_PAYMENT_TTL_MS ?? 10 * 60_000);

async function requireCustomer(email: string) {
  const customer = await findCustomerByEmail(email);
  if (!customer)
    throw new OrderError("No customer found with this email.", "email");
  return customer;
}

const productIds = (items: OrderItemInput[]) =>
  mergeItems(items).map((i) => i.productId);

export async function quoteOrder(input: CreateOrderInput) {
  const customer = await requireCustomer(input.email);
  const products = await findProductsForOrder(productIds(input.items));
  return priceOrder({ ...input, customer, products });
}

export async function createOrder(input: CreateOrderInput) {
  const customer = await requireCustomer(input.email);

  const orderId = await db.transaction(async (tx) => {
    const products = await findProductsForOrder(productIds(input.items), tx);
    const { lines, ...totals } = priceOrder({ ...input, customer, products });
    await reserveStock(tx, lines);

    const [order] = await tx
      .insert(orders)
      .values({
        ...totals,
        customerId: customer.id,
        expiresAt: new Date(Date.now() + PAYMENT_TTL_MS),
      })
      .returning({ id: orders.id });
    await tx
      .insert(orderLines)
      .values(lines.map((line) => ({ ...line, orderId: order.id })));
    return order.id;
  });

  const order = await getOrder(orderId);
  if (!order) throw new Error(`Order ${orderId} vanished after commit`);
  return order;
}

export async function getOrder(id: string) {
  const order = await db.query.orders.findFirst({
    where: { id },
    ...orderColumns,
  });
  return order ?? null;
}

export async function listOrdersByEmail(
  email: string,
  page: { limit: number; offset: number },
) {
  const customer = await requireCustomer(email);
  return db.query.orders.findMany({
    where: { customerId: customer.id },
    orderBy: { createdAt: "desc" },
    ...page,
    ...orderColumns,
  });
}
