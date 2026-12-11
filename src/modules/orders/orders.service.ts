import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "../../db/index.js";
import { envNumber } from "../../env.js";
import { orderLines, orders, paymentAttempts } from "../../db/schema.js";
import { ConflictError, NotFoundError } from "../../errors.js";
import {
  findCustomerByEmail,
  incrementAbandonedOrders,
  incrementCompletedOrders,
} from "../customers/index.js";
import { enqueueOutboxEvent } from "../outbox/index.js";
import {
  findProductsForOrder,
  releaseStock,
  reserveStock,
} from "../products/index.js";
import type { CreateOrderInput } from "./dto/orders.dto.js";
import { mergeItems, OrderError, priceOrder } from "./orders.pricing.js";
import { transitionOrder } from "./orders.state.js";
import type { OrderItemInput } from "./types/orders.types.js";

const orderColumns = {
  columns: {
    customerId: false,
    updatedAt: false,
    refundIdempotencyKey: false,
  },
  with: {
    customer: { columns: { name: true, email: true } },
    lines: { columns: { id: false, orderId: false }, orderBy: { id: "asc" } },
    paymentAttempts: {
      columns: { id: true, outcome: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    },
  },
} as const;

const PAYMENT_TTL_MS = envNumber("ORDER_PAYMENT_TTL_MS", 10 * 60_000, {
  min: 1,
});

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
        expiresAt: sql`now() + (${PAYMENT_TTL_MS} * interval '1 millisecond')`,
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

export async function payOrder(
  orderId: string,
  outcome: "succeeded" | "failed",
  idempotencyKey?: string,
) {
  await db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        customerId: orders.customerId,
        orderStatus: orders.orderStatus,
        paymentStatus: orders.paymentStatus,
        expiresAt: orders.expiresAt,
        now: sql<Date>`now()`,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");

    if (!order) throw new NotFoundError("Order not found.");

    if (idempotencyKey) {
      const [existing] = await tx
        .select({
          id: paymentAttempts.id,
          outcome: paymentAttempts.outcome,
        })
        .from(paymentAttempts)
        .where(
          and(
            eq(paymentAttempts.orderId, orderId),
            eq(paymentAttempts.idempotencyKey, idempotencyKey),
          ),
        );
      if (existing) {
        if (existing.outcome !== outcome) {
          throw new ConflictError(
            "Idempotency key already used with a different outcome.",
          );
        }
        return;
      }
    }

    if (
      order.paymentStatus === "pending" &&
      new Date(order.expiresAt).getTime() <= new Date(order.now).getTime()
    ) {
      throw new ConflictError("Order has expired and can no longer be paid.");
    }

    const next = transitionOrder(
      order,
      outcome === "succeeded" ? "payment_succeeded" : "payment_failed",
    );

    await tx.insert(paymentAttempts).values({
      orderId,
      outcome,
      idempotencyKey: idempotencyKey ?? null,
    });

    if (outcome === "succeeded") {
      const [updated] = await tx
        .update(orders)
        .set({
          orderStatus: next.orderStatus,
          paymentStatus: next.paymentStatus,
        })
        .where(
          and(
            eq(orders.id, orderId),
            eq(orders.paymentStatus, "pending"),
            sql`${orders.expiresAt} > now()`,
          ),
        )
        .returning({ id: orders.id });

      if (!updated) {
        throw new ConflictError("Order has expired and can no longer be paid.");
      }
      await incrementCompletedOrders(tx, order.customerId);
      await enqueueOutboxEvent(tx, {
        eventType: "order_confirmation_email",
        aggregateId: orderId,
        dedupeKey: `order-confirmation:${orderId}`,
        payload: { orderId },
      });
    }
  });

  const order = await getOrder(orderId);
  if (!order) throw new Error(`Order ${orderId} vanished after commit`);
  return order;
}

export async function expireOverdueOrders(batchSize = 50): Promise<number> {
  return db.transaction(async (tx) => {
    const overdue = await tx
      .select({ id: orders.id, customerId: orders.customerId })
      .from(orders)
      .where(
        and(
          eq(orders.paymentStatus, "pending"),
          sql`${orders.expiresAt} <= now()`,
        ),
      )
      .orderBy(asc(orders.expiresAt))
      .limit(batchSize)
      .for("update", { skipLocked: true });

    if (overdue.length === 0) return 0;

    const next = transitionOrder(
      { orderStatus: "awaiting_payment", paymentStatus: "pending" },
      "expire",
    );
    const ids = overdue.map((o) => o.id);

    await tx
      .update(orders)
      .set({
        orderStatus: next.orderStatus,
        paymentStatus: next.paymentStatus,
      })
      .where(inArray(orders.id, ids));

    const lines = await tx
      .select({
        productId: orderLines.productId,
        quantity: orderLines.quantity,
      })
      .from(orderLines)
      .where(inArray(orderLines.orderId, ids));

    await releaseStock(tx, lines);

    const byCustomer = new Map<string, number>();
    for (const { customerId } of overdue) {
      byCustomer.set(customerId, (byCustomer.get(customerId) ?? 0) + 1);
    }
    await incrementAbandonedOrders(
      tx,
      [...byCustomer.entries()].map(([customerId, count]) => ({
        customerId,
        count,
      })),
    );

    return overdue.length;
  });
}

export async function expireAllOverdueOrders(batchSize = 50): Promise<number> {
  let total = 0;
  while (true) {
    const expired = await expireOverdueOrders(batchSize);
    total += expired;
    if (expired < batchSize) return total;
  }
}
