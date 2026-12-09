import { db } from "../../db/index.js";
import { orderLines, orders } from "../../db/schema.js";
import { findCustomerByEmail } from "../customers/index.js";
import { findProductsForOrder, reserveStock } from "../products/index.js";
import {
  toOrderDto,
  toQuoteDto,
  type OrderDto,
  type QuoteDto,
} from "./dto/orders.dto.js";
import {
  mergeItems,
  OrderError,
  priceOrder,
  type OrderItemInput,
} from "./orders.pricing.js";

const PAYMENT_TTL_MS = Number(process.env.ORDER_PAYMENT_TTL_MS ?? 10 * 60_000);

export interface CreateOrderInput {
  email: string;
  couponCode?: string;
  items: OrderItemInput[];
}

async function requireCustomer(email: string) {
  const customer = await findCustomerByEmail(email);
  if (!customer)
    throw new OrderError("No customer found with this email.", "email");
  return customer;
}

const productIds = (items: OrderItemInput[]) =>
  mergeItems(items).map((i) => i.productId);

/** Prices a draft order without saving it or reserving stock (checkout preview). */
export async function quoteOrder(input: CreateOrderInput): Promise<QuoteDto> {
  const customer = await requireCustomer(input.email);
  const products = await findProductsForOrder(productIds(input.items));
  return toQuoteDto(priceOrder({ ...input, customer, products }));
}

/** Prices the order, reserves stock and saves it in one transaction; it then awaits payment. */
export async function createOrder(input: CreateOrderInput): Promise<OrderDto> {
  const customer = await requireCustomer(input.email);

  const orderId = await db.transaction(async (tx) => {
    // Locked rows: the stock checked by priceOrder can't change before reserveStock.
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

const orderDetails = {
  customer: { columns: { name: true, email: true } },
  lines: { orderBy: { id: "asc" } },
} as const;

export async function getOrder(id: string): Promise<OrderDto | null> {
  const row = await db.query.orders.findFirst({
    where: { id },
    with: orderDetails,
  });
  return row ? toOrderDto(row) : null;
}

/** Newest first; served by the orders(customer_id, created_at) index. */
export async function listOrdersByEmail(
  email: string,
  page: { limit: number; offset: number },
): Promise<OrderDto[]> {
  const customer = await requireCustomer(email);
  const rows = await db.query.orders.findMany({
    where: { customerId: customer.id },
    orderBy: { createdAt: "desc" },
    ...page,
    with: orderDetails,
  });
  return rows.map(toOrderDto);
}
