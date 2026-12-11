import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

import { db } from "../../db/index.js";
import { orderLines, orders } from "../../db/schema.js";
import { NotFoundError } from "../../errors.js";
import { decrementCompletedOrders } from "../customers/index.js";
import { enqueueOutboxEvent } from "../outbox/index.js";
import { releaseStock } from "../products/index.js";
import { getOrder } from "./orders.service.js";
import { transitionOrder } from "./orders.state.js";

export async function requestRefund(orderId: string, idempotencyKey?: string) {
  await db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        orderStatus: orders.orderStatus,
        paymentStatus: orders.paymentStatus,
        refundIdempotencyKey: orders.refundIdempotencyKey,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");

    if (!order) throw new NotFoundError("Order not found.");

    if (
      idempotencyKey &&
      order.refundIdempotencyKey === idempotencyKey &&
      (order.paymentStatus === "refund_pending" ||
        order.paymentStatus === "refunded")
    ) {
      return;
    }

    const isRetry = order.paymentStatus === "refund_failed";
    const next = transitionOrder(order, "refund_requested");
    const dedupeKey =
      !isRetry && idempotencyKey
        ? `order-refund:${orderId}:${idempotencyKey}`
        : `order-refund:${orderId}:${randomUUID()}`;

    await tx
      .update(orders)
      .set({
        orderStatus: next.orderStatus,
        paymentStatus: next.paymentStatus,
        refundIdempotencyKey: idempotencyKey ?? order.refundIdempotencyKey,
      })
      .where(eq(orders.id, orderId));

    await enqueueOutboxEvent(tx, {
      eventType: "order_refund_requested",
      aggregateId: orderId,
      dedupeKey,
      payload: { orderId },
    });
  });

  const order = await getOrder(orderId);
  if (!order) throw new Error(`Order ${orderId} vanished after commit`);
  return order;
}

export async function completeRefund(orderId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        customerId: orders.customerId,
        orderStatus: orders.orderStatus,
        paymentStatus: orders.paymentStatus,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");

    if (!order || order.paymentStatus !== "refund_pending") return false;

    const next = transitionOrder(order, "refund_succeeded");

    const [updated] = await tx
      .update(orders)
      .set({
        orderStatus: next.orderStatus,
        paymentStatus: next.paymentStatus,
      })
      .where(and(eq(orders.id, orderId), eq(orders.paymentStatus, "refund_pending")))
      .returning({ id: orders.id });

    if (!updated) return false;

    const lines = await tx
      .select({
        productId: orderLines.productId,
        quantity: orderLines.quantity,
      })
      .from(orderLines)
      .where(eq(orderLines.orderId, orderId));

    await releaseStock(tx, lines);
    await decrementCompletedOrders(tx, order.customerId);

    return true;
  });
}

export async function failRefund(orderId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        orderStatus: orders.orderStatus,
        paymentStatus: orders.paymentStatus,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");

    if (!order || order.paymentStatus !== "refund_pending") return false;

    const next = transitionOrder(order, "refund_failed");

    const [updated] = await tx
      .update(orders)
      .set({
        orderStatus: next.orderStatus,
        paymentStatus: next.paymentStatus,
      })
      .where(and(eq(orders.id, orderId), eq(orders.paymentStatus, "refund_pending")))
      .returning({ id: orders.id });

    return Boolean(updated);
  });
}
