import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";

import { db } from "../../../db/index.js";
import { customers, orders, products } from "../../../db/schema.js";
import { ConflictError } from "../../../errors.js";
import {
  createOrder,
  expireOverdueOrders,
  getOrder,
  payOrder,
} from "../orders.service.js";

const testCustomerId = randomUUID();
const testProductId = randomUUID();
const testEmail = `test-${testCustomerId}@example.com`;
let dbAvailable = true;

async function makeOrder(quantity = 1) {
  return createOrder({
    email: testEmail,
    items: [{ productId: testProductId, quantity }],
  });
}

describe("payments and expiry integration", () => {
  before(async () => {
    try {
      await db.execute(sql`select 1`);
      await db.insert(customers).values({
        id: testCustomerId,
        name: "Test Customer",
        email: testEmail,
        deliveryCountry: "GB",
        orderCurrency: "GBP",
      });
      await db.insert(products).values({
        id: testProductId,
        name: "Test Desk",
        shortDescription: "Test item",
        inStock: 20,
        allowSellingWhenOutOfStock: false,
        category: "furniture",
        priceGbpMinor: 10000,
        priceEurMinor: 12000,
      });
    } catch {
      dbAvailable = false;
    }
  });

  after(async () => {
    if (dbAvailable) {
      await db.delete(orders).where(eq(orders.customerId, testCustomerId));
      await db.delete(customers).where(eq(customers.id, testCustomerId));
      await db.delete(products).where(eq(products.id, testProductId));
    }
    await db.$client.end();
  });

  it("keeps order pending on failed payment and allows retry to succeed", async (t) => {
    if (!dbAvailable) return t.skip("Postgres is not reachable");

    const [beforeCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    const created = await makeOrder(1);
    const failed = await payOrder(created.id, "failed", randomUUID());
    assert.equal(failed.paymentStatus, "pending");
    assert.equal(failed.orderStatus, "awaiting_payment");
    assert.equal(failed.paymentAttempts.length, 1);
    assert.equal(failed.paymentAttempts[0].outcome, "failed");

    const paid = await payOrder(created.id, "succeeded", randomUUID());
    assert.equal(paid.paymentStatus, "paid");
    assert.equal(paid.orderStatus, "confirmed");
    assert.equal(paid.paymentAttempts.length, 2);
    assert.deepEqual(
      paid.paymentAttempts.map((a) => a.outcome),
      ["failed", "succeeded"],
    );

    const [afterCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));
    assert.equal(afterCustomer.completed, beforeCustomer.completed + 1);
  });

  it("replays idempotent payment requests and rejects mismatched outcome", async (t) => {
    if (!dbAvailable) return t.skip("Postgres is not reachable");

    const [beforeCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    const created = await makeOrder(1);
    const key = randomUUID();

    const first = await payOrder(created.id, "succeeded", key);
    const replay = await payOrder(created.id, "succeeded", key);

    assert.equal(replay.paymentStatus, "paid");
    assert.equal(replay.paymentAttempts.length, 1);
    assert.equal(replay.paymentAttempts[0].id, first.paymentAttempts[0].id);

    const [afterCustomer] = await db
      .select({ completed: customers.completedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));
    assert.equal(afterCustomer.completed, beforeCustomer.completed + 1);

    await assert.rejects(
      () => payOrder(created.id, "failed", key),
      ConflictError,
    );
  });

  it("rejects payment on an overdue pending order before the sweeper runs", async (t) => {
    if (!dbAvailable) return t.skip("Postgres is not reachable");

    const created = await makeOrder(1);
    await db
      .update(orders)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orders.id, created.id));

    await assert.rejects(
      () => payOrder(created.id, "succeeded", randomUUID()),
      ConflictError,
    );

    const current = await getOrder(created.id);
    assert.equal(current?.paymentAttempts.length, 0);
  });

  it("allows only one winner on concurrent double-pay", async (t) => {
    if (!dbAvailable) return t.skip("Postgres is not reachable");

    const created = await makeOrder(1);
    const results = await Promise.allSettled([
      payOrder(created.id, "succeeded", randomUUID()),
      payOrder(created.id, "succeeded", randomUUID()),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].reason instanceof ConflictError);
  });

  it("expires only overdue pending orders, releases stock, increments abandoned count, and is idempotent", async (t) => {
    if (!dbAvailable) return t.skip("Postgres is not reachable");

    await expireOverdueOrders();

    const overdue = await makeOrder(3);
    const activePending = await makeOrder(2);
    const paidOrder = await makeOrder(1);
    await payOrder(paidOrder.id, "succeeded", randomUUID());

    await db
      .update(orders)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orders.id, overdue.id));

    const [beforeProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [beforeCustomer] = await db
      .select({ abandoned: customers.abandonedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    const expiredFirst = await expireOverdueOrders();
    assert.ok(expiredFirst >= 1);

    const expiredSecond = await expireOverdueOrders();
    assert.equal(expiredSecond, 0);

    const overdueAfter = await getOrder(overdue.id);
    const activeAfter = await getOrder(activePending.id);
    const paidAfter = await getOrder(paidOrder.id);

    assert.equal(overdueAfter?.paymentStatus, "expired");
    assert.equal(overdueAfter?.orderStatus, "cancelled");
    assert.equal(activeAfter?.paymentStatus, "pending");
    assert.equal(paidAfter?.paymentStatus, "paid");

    const [afterProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [afterCustomer] = await db
      .select({ abandoned: customers.abandonedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    assert.equal(afterProduct.inStock, beforeProduct.inStock + 3);
    assert.equal(afterCustomer.abandoned, beforeCustomer.abandoned + 1);
  });

  it("does not double-process when expireOverdueOrders runs concurrently", async (t) => {
    if (!dbAvailable) return t.skip("Postgres is not reachable");

    await expireOverdueOrders();

    const overdue = await makeOrder(4);
    await db
      .update(orders)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orders.id, overdue.id));

    const [beforeProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [beforeCustomer] = await db
      .select({ abandoned: customers.abandonedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    const [a, b] = await Promise.all([
      expireOverdueOrders(),
      expireOverdueOrders(),
    ]);
    assert.equal(a + b, 1);

    const [afterProduct] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, testProductId));
    const [afterCustomer] = await db
      .select({ abandoned: customers.abandonedOrdersCount })
      .from(customers)
      .where(eq(customers.id, testCustomerId));

    assert.equal(afterProduct.inStock, beforeProduct.inStock + 4);
    assert.equal(afterCustomer.abandoned, beforeCustomer.abandoned + 1);
  });
});
