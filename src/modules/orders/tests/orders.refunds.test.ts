import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";

import { db } from "../../../db/index.js";
import { customers, orders, outboxEvents, products } from "../../../db/schema.js";
import { ConflictError } from "../../../errors.js";
import { completeRefund, failRefund, requestRefund } from "../orders.refunds.js";
import { createOrder, getOrder, payOrder } from "../orders.service.js";

const testCustomerId = randomUUID();
const testProductId = randomUUID();
const testEmail = `refund-${testCustomerId}@example.com`;
let seeded = false;

async function makeOrder(quantity = 1) {
  return createOrder({
    email: testEmail,
    items: [{ productId: testProductId, quantity }],
  });
}

describe("refunds integration", () => {
  before(async () => {
    try {
      await db.execute(sql`select 1`);
    } catch (err) {
      throw new Error(
        "Postgres is not reachable. Start services with `npm run services:up` or run `npm run test:unit`.",
        { cause: err },
      );
    }

    await db.insert(customers).values({
      id: testCustomerId,
      name: "Refund Tester",
      email: testEmail,
      deliveryCountry: "GB",
      orderCurrency: "GBP",
    });
    await db.insert(products).values({
      id: testProductId,
      name: "Refund Desk",
      shortDescription: "Test desk",
      inStock: 20,
      allowSellingWhenOutOfStock: false,
      category: "furniture",
      priceGbpMinor: 10000,
      priceEurMinor: 12000,
    });
    seeded = true;
  });

  after(async () => {
    if (seeded) {
      const orderRows = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.customerId, testCustomerId));
      for (const row of orderRows) {
        await db.delete(outboxEvents).where(eq(outboxEvents.aggregateId, row.id));
      }
      await db.delete(orders).where(eq(orders.customerId, testCustomerId));
      await db.delete(customers).where(eq(customers.id, testCustomerId));
      await db.delete(products).where(eq(products.id, testProductId));
    }
    await db.$client.end();
  });

  it("rejects refund on pending and expired orders", async () => {
    const pending = await makeOrder(1);
    await assert.rejects(
      () => requestRefund(pending.id, randomUUID()),
      ConflictError,
    );

    await db
      .update(orders)
      .set({ orderStatus: "cancelled", paymentStatus: "expired" })
      .where(eq(orders.id, pending.id));
    await assert.rejects(
      () => requestRefund(pending.id, randomUUID()),
      ConflictError,
    );
  });

  it("requests refund idempotently and enqueues an outbox event", async () => {
    const order = await makeOrder(2);
    await payOrder(order.id, "succeeded", randomUUID());

    const key = randomUUID();
    const first = await requestRefund(order.id, key);
    assert.equal(first.paymentStatus, "refund_pending");
    assert.equal(first.orderStatus, "confirmed");

    const replay = await requestRefund(order.id, key);
    assert.equal(replay.paymentStatus, "refund_pending");

    await assert.rejects(
      () => requestRefund(order.id, randomUUID()),
      ConflictError,
    );

    const events = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.dedupeKey, `order-refund:${order.id}:${key}`));
    assert.equal(events.length, 1);
    assert.equal(events[0].eventType, "order_refund_requested");
  });

  it("completes refund, restores stock, decrements completed count, and is idempotent", async () => {
    const order = await makeOrder(3);
    await payOrder(order.id, "succeeded", randomUUID());

    const [beforeProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [beforeCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    await requestRefund(order.id, randomUUID());
    const completedFirst = await completeRefund(order.id);
    assert.equal(completedFirst, true);

    const completedSecond = await completeRefund(order.id);
    assert.equal(completedSecond, false);

    const updated = await getOrder(order.id);
    assert.equal(updated?.paymentStatus, "refunded");
    assert.equal(updated?.orderStatus, "refunded");

    const [afterProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [afterCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    assert.equal(afterProduct.inStock, beforeProduct.inStock + 3);
    assert.equal(afterCustomer.completed, beforeCustomer.completed - 1);
  });

  it("does not double-restock or double-decrement when completeRefund runs concurrently", async () => {
    const order = await makeOrder(3);
    await payOrder(order.id, "succeeded", randomUUID());

    const [beforeProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [beforeCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    await requestRefund(order.id, randomUUID());
    const results = await Promise.all([
      completeRefund(order.id),
      completeRefund(order.id),
    ]);
    assert.equal(results.filter(Boolean).length, 1);

    const updated = await getOrder(order.id);
    assert.equal(updated?.paymentStatus, "refunded");
    assert.equal(updated?.orderStatus, "refunded");

    const [afterProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [afterCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    assert.equal(afterProduct.inStock, beforeProduct.inStock + 3);
    assert.equal(afterCustomer.completed, beforeCustomer.completed - 1);
  });

  it("transitions to refund_failed on failure without touching stock and allows retry", async () => {
    const order = await makeOrder(2);
    await payOrder(order.id, "succeeded", randomUUID());
    await requestRefund(order.id, randomUUID());

    const [beforeProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));

    const failed = await failRefund(order.id);
    assert.equal(failed, true);

    const failedOrder = await getOrder(order.id);
    assert.equal(failedOrder?.paymentStatus, "refund_failed");
    assert.equal(failedOrder?.orderStatus, "confirmed");

    const [midProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    assert.equal(midProduct.inStock, beforeProduct.inStock);

    const retried = await requestRefund(order.id, randomUUID());
    assert.equal(retried.paymentStatus, "refund_pending");

    const completed = await completeRefund(order.id);
    assert.equal(completed, true);

    const [afterProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    assert.equal(afterProduct.inStock, beforeProduct.inStock + 2);
  });

  it("enqueues a fresh outbox event when retrying a failed refund with the same idempotency key", async () => {
    const order = await makeOrder(1);
    await payOrder(order.id, "succeeded", randomUUID());

    const key = randomUUID();
    await requestRefund(order.id, key);
    await failRefund(order.id);

    const retried = await requestRefund(order.id, key);
    assert.equal(retried.paymentStatus, "refund_pending");

    const events = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, order.id));
    const refundEvents = events.filter(
      (e) => e.eventType === "order_refund_requested",
    );
    assert.equal(refundEvents.length, 2);
  });
});
