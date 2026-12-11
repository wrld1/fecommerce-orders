import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, inArray, sql } from "drizzle-orm";

import { app } from "../../../app.js";
import { db } from "../../../db/index.js";
import {
  customers,
  orders,
  outboxEvents,
  products,
} from "../../../db/schema.js";
import { redis } from "../../../redis.js";
import { deliverOrderConfirmationEmail } from "../../notifications/notifications.service.js";
import { OrderError } from "../orders.pricing.js";
import { createOrder } from "../orders.service.js";

const testCustomerId = randomUUID();
const testProductId = randomUUID();
const lastUnitProductId = randomUUID();
const testEmail = `api-${testCustomerId}@example.com`;
let seeded = false;

async function jsonRequest(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const res = await app.request(path, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...init.headers,
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe("orders HTTP API and stock concurrency", () => {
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
      name: "API Tester",
      email: testEmail,
      deliveryCountry: "GB",
      orderCurrency: "GBP",
    });
    await db.insert(products).values([
      {
        id: testProductId,
        name: "API Chair",
        shortDescription: "Office chair",
        inStock: 10,
        allowSellingWhenOutOfStock: false,
        category: "furniture",
        priceGbpMinor: 15000,
        priceEurMinor: 18000,
      },
      {
        id: lastUnitProductId,
        name: "Last Unit Monitor",
        shortDescription: "Single unit left",
        inStock: 1,
        allowSellingWhenOutOfStock: false,
        category: "electronics",
        priceGbpMinor: 30000,
        priceEurMinor: 35000,
      },
    ]);
    seeded = true;
  });

  after(async () => {
    if (seeded) {
      const orderRows = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.customerId, testCustomerId));
      const orderIds = orderRows.map((o) => o.id);
      if (orderIds.length > 0) {
        await db
          .delete(outboxEvents)
          .where(inArray(outboxEvents.aggregateId, orderIds));
      }
      await db.delete(orders).where(eq(orders.customerId, testCustomerId));
      await db.delete(customers).where(eq(customers.id, testCustomerId));
      await db
        .delete(products)
        .where(inArray(products.id, [testProductId, lastUnitProductId]));
    }
    redis.disconnect();
    await db.$client.end();
  });

  it("handles the full HTTP order lifecycle and maps domain, validation, not-found, and conflict errors", async () => {
    const unknownEmail = await jsonRequest("/api/orders", {
      method: "POST",
      body: {
        email: "missing@example.com",
        items: [{ productId: testProductId, quantity: 1 }],
      },
    });
    assert.equal(unknownEmail.status, 422);
    assert.equal(unknownEmail.data.field, "email");

    const invalidBody = await jsonRequest("/api/orders", {
      method: "POST",
      body: { email: "not-an-email", items: [] },
    });
    assert.equal(invalidBody.status, 400);

    const notFound = await jsonRequest(`/api/orders/${randomUUID()}`);
    assert.equal(notFound.status, 404);

    const quote = await jsonRequest("/api/orders/quote", {
      method: "POST",
      body: {
        email: testEmail,
        items: [{ productId: testProductId, quantity: 2 }],
      },
    });
    assert.equal(quote.status, 200);
    assert.equal(quote.data.subtotalMinor, 30000);
    assert.equal(quote.data.vatMinor, 6000);
    assert.equal(quote.data.totalMinor, 36000);

    const created = await jsonRequest("/api/orders", {
      method: "POST",
      body: {
        email: testEmail,
        items: [{ productId: testProductId, quantity: 2 }],
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.paymentStatus, "pending");
    assert.equal(created.data.orderStatus, "awaiting_payment");

    const paid = await jsonRequest(`/api/orders/${created.data.id}/payments`, {
      method: "POST",
      headers: { "Idempotency-Key": randomUUID() },
      body: { outcome: "succeeded" },
    });
    assert.equal(paid.status, 200);
    assert.equal(paid.data.paymentStatus, "paid");
    assert.equal(paid.data.orderStatus, "confirmed");

    const doublePay = await jsonRequest(
      `/api/orders/${created.data.id}/payments`,
      {
        method: "POST",
        headers: { "Idempotency-Key": randomUUID() },
        body: { outcome: "succeeded" },
      },
    );
    assert.equal(doublePay.status, 409);

    const refund = await jsonRequest(`/api/orders/${created.data.id}/refunds`, {
      method: "POST",
      headers: { "Idempotency-Key": randomUUID() },
    });
    assert.equal(refund.status, 200);
    assert.equal(refund.data.paymentStatus, "refund_pending");

    const doubleRefund = await jsonRequest(
      `/api/orders/${created.data.id}/refunds`,
      {
        method: "POST",
        headers: { "Idempotency-Key": randomUUID() },
      },
    );
    assert.equal(doubleRefund.status, 409);

    await deliverOrderConfirmationEmail(created.data.id, {
      attemptNumber: 1,
      maxAttempts: 3,
      sender: async () => {},
    });

    const emails = await jsonRequest(
      `/api/notifications/emails?orderId=${created.data.id}`,
    );
    assert.equal(emails.status, 200);
    assert.equal(emails.data.length, 1);
    assert.equal(emails.data[0].orderId, created.data.id);
    assert.equal(emails.data[0].status, "sent");
    assert.equal(emails.data[0].recipientEmail, testEmail);
  });

  it("prevents overselling when two orders compete for the last unit in stock", async () => {

    const results = await Promise.allSettled([
      createOrder({
        email: testEmail,
        items: [{ productId: lastUnitProductId, quantity: 1 }],
      }),
      createOrder({
        email: testEmail,
        items: [{ productId: lastUnitProductId, quantity: 1 }],
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].reason instanceof OrderError);
    assert.equal(rejected[0].reason.field, "items");

    const [productAfter] = await db
      .select({ inStock: products.inStock })
      .from(products)
      .where(eq(products.id, lastUnitProductId));
    assert.equal(productAfter.inStock, 0);
  });
});
