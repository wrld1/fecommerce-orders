import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";

import { db } from "../../../db/index.js";
import {
  customers,
  emailNotifications,
  orders,
  outboxEvents,
  products,
} from "../../../db/schema.js";
import { createOrder, getOrder, payOrder } from "../../orders/orders.service.js";
import { relayOutboxBatch } from "../../outbox/outbox.service.js";
import {
  deliverOrderConfirmationEmail,
  formatOrderConfirmationEmail,
  retryDeadLetterEmail,
} from "../notifications.service.js";

const testCustomerId = randomUUID();
const testProductId = randomUUID();
const testEmail = `notify-${testCustomerId}@example.com`;
let seeded = false;

describe("formatOrderConfirmationEmail", () => {
  it("formats order details, discount, VAT, and total", () => {
    const message = formatOrderConfirmationEmail({
      id: "11111111-1111-4111-8111-111111111111",
      customer: { name: "Alice Smith", email: "alice@example.com" },
      currency: "GBP",
      deliveryCountry: "GB",
      vatRateBps: 2000,
      couponCode: "WELCOME10",
      discountPercentage: 10,
      subtotalMinor: 2000,
      discountMinor: 200,
      vatMinor: 360,
      totalMinor: 2160,
      orderStatus: "confirmed",
      paymentStatus: "paid",
      paymentAttempts: [],
      createdAt: new Date(),
      expiresAt: new Date(),
      lines: [
        {
          productId: "22222222-2222-4222-8222-222222222222",
          productName: "Oak Desk",
          category: "furniture",
          quantity: 2,
          unitPriceMinor: 1000,
          netMinor: 2000,
          discountMinor: 200,
          vatMinor: 360,
          totalMinor: 2160,
        },
      ],
    });

    assert.equal(message.to, "alice@example.com");
    assert.match(message.subject, /11111111-1111-4111-8111-111111111111/);
    assert.match(message.body, /2 × Oak Desk/);
    assert.match(message.body, /WELCOME10/);
    assert.match(message.body, /VAT \(20%\): £3\.60/);
    assert.match(message.body, /Total paid: £21\.60 GBP/);

    const fractional = formatOrderConfirmationEmail({
      id: "11111111-1111-4111-8111-111111111111",
      customer: { name: "Seán Murphy", email: "sean@example.ie" },
      currency: "EUR",
      deliveryCountry: "IE",
      vatRateBps: 1350,
      couponCode: null,
      discountPercentage: null,
      subtotalMinor: 1000,
      discountMinor: 0,
      vatMinor: 135,
      totalMinor: 1135,
      orderStatus: "confirmed",
      paymentStatus: "paid",
      paymentAttempts: [],
      createdAt: new Date(),
      expiresAt: new Date(),
      lines: [
        {
          productId: "22222222-2222-4222-8222-222222222222",
          productName: "Desk Lamp",
          category: null,
          quantity: 1,
          unitPriceMinor: 1000,
          netMinor: 1000,
          discountMinor: 0,
          vatMinor: 135,
          totalMinor: 1135,
        },
      ],
    });
    assert.match(fractional.body, /VAT \(13\.5%\): €1\.35/);
  });
});

describe("notifications and outbox integration", () => {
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
      name: "Notification Tester",
      email: testEmail,
      deliveryCountry: "GB",
      orderCurrency: "GBP",
    });
    await db.insert(products).values({
      id: testProductId,
      name: "Test Lamp",
      shortDescription: "LED lamp",
      inStock: 20,
      allowSellingWhenOutOfStock: false,
      category: null,
      priceGbpMinor: 2500,
      priceEurMinor: 3000,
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

  it("enqueues an outbox event on payment success and relays once", async () => {
    const order = await createOrder({
      email: testEmail,
      items: [{ productId: testProductId, quantity: 1 }],
    });
    await payOrder(order.id, "succeeded", randomUUID());

    const [eventBefore] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.dedupeKey, `order-confirmation:${order.id}`));

    assert.ok(eventBefore);
    assert.equal(eventBefore.eventType, "order_confirmation_email");
    assert.equal(eventBefore.publishedAt, null);

    const publishedKeys: string[] = [];
    await relayOutboxBatch(async (event) => {
      publishedKeys.push(event.dedupeKey);
    });
    assert.ok(publishedKeys.includes(`order-confirmation:${order.id}`));

    const [eventAfter] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.dedupeKey, `order-confirmation:${order.id}`));
    assert.ok(eventAfter.publishedAt);

    const secondKeys: string[] = [];
    await relayOutboxBatch(async (event) => {
      secondKeys.push(event.dedupeKey);
    });
    assert.equal(
      secondKeys.includes(`order-confirmation:${order.id}`),
      false,
    );
  });

  it("retries failed email delivery without affecting order status and deduplicates after sent", async () => {
    const order = await createOrder({
      email: testEmail,
      items: [{ productId: testProductId, quantity: 1 }],
    });
    await payOrder(order.id, "succeeded", randomUUID());

    await assert.rejects(
      () =>
        deliverOrderConfirmationEmail(order.id, {
          attemptNumber: 1,
          maxAttempts: 3,
          sender: async () => {
            throw new Error("SMTP timeout");
          },
        }),
      /SMTP timeout/,
    );

    const [afterFail] = await db
      .select()
      .from(emailNotifications)
      .where(eq(emailNotifications.orderId, order.id));
    assert.equal(afterFail.status, "pending");
    assert.equal(afterFail.attempts, 1);
    assert.equal(afterFail.lastError, "SMTP timeout");

    const orderAfterFail = await getOrder(order.id);
    assert.equal(orderAfterFail?.orderStatus, "confirmed");
    assert.equal(orderAfterFail?.paymentStatus, "paid");

    let sentCount = 0;
    const secondResult = await deliverOrderConfirmationEmail(order.id, {
      attemptNumber: 2,
      maxAttempts: 3,
      sender: async () => {
        sentCount += 1;
      },
    });
    assert.equal(secondResult, "sent");
    assert.equal(sentCount, 1);

    const thirdResult = await deliverOrderConfirmationEmail(order.id, {
      attemptNumber: 3,
      maxAttempts: 3,
      sender: async () => {
        sentCount += 1;
      },
    });
    assert.equal(thirdResult, "skipped");
    assert.equal(sentCount, 1);
  });

  it("moves email to dead_letter after max attempts and allows manual retry", async () => {
    const order = await createOrder({
      email: testEmail,
      items: [{ productId: testProductId, quantity: 1 }],
    });
    await payOrder(order.id, "succeeded", randomUUID());

    await assert.rejects(() =>
      deliverOrderConfirmationEmail(order.id, {
        attemptNumber: 3,
        maxAttempts: 3,
        sender: async () => {
          throw new Error("Permanent bounce");
        },
      }),
    );

    const [dead] = await db
      .select()
      .from(emailNotifications)
      .where(eq(emailNotifications.orderId, order.id));
    assert.equal(dead.status, "dead_letter");
    assert.equal(dead.attempts, 3);
    assert.equal(dead.lastError, "Permanent bounce");

    const retried = await retryDeadLetterEmail(dead.id);
    assert.equal(retried.status, "pending");
    assert.equal(retried.lastError, null);

    const retryOutbox = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, order.id));
    assert.ok(
      retryOutbox.some((e) => e.dedupeKey.startsWith(`order-confirmation-retry:${dead.id}:`)),
    );

    let sentCount = 0;
    const redelivered = await deliverOrderConfirmationEmail(order.id, {
      attemptNumber: 1,
      maxAttempts: 3,
      sender: async () => {
        sentCount += 1;
      },
    });
    assert.equal(redelivered, "sent");
    assert.equal(sentCount, 1);

    const [sentRow] = await db
      .select()
      .from(emailNotifications)
      .where(eq(emailNotifications.id, dead.id));
    assert.equal(sentRow.status, "sent");
    assert.equal(sentRow.lastError, null);
    assert.ok(sentRow.sentAt);
  });

  it("sends only once when two delivery attempts overlap concurrently", async () => {
    const order = await createOrder({
      email: testEmail,
      items: [{ productId: testProductId, quantity: 1 }],
    });
    await payOrder(order.id, "succeeded", randomUUID());

    let sendCount = 0;
    const slowSender = async () => {
      sendCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 40));
    };

    const results = await Promise.all([
      deliverOrderConfirmationEmail(order.id, {
        attemptNumber: 1,
        maxAttempts: 3,
        sender: slowSender,
      }),
      deliverOrderConfirmationEmail(order.id, {
        attemptNumber: 1,
        maxAttempts: 3,
        sender: slowSender,
      }),
    ]);

    assert.equal(sendCount, 1);
    assert.deepEqual(results.sort(), ["sent", "skipped"]);
  });

  it("marks permanently failing outbox events as failed so newer events still relay", async (t) => {
    await relayOutboxBatch(async () => {});

    const badOrder = await createOrder({
      email: testEmail,
      items: [{ productId: testProductId, quantity: 1 }],
    });
    await payOrder(badOrder.id, "succeeded", randomUUID());

    t.mock.method(console, "error", () => {});
    await relayOutboxBatch(
      async () => {
        throw new Error("Queue unavailable");
      },
      50,
      1,
    );

    const [failedEvent] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.dedupeKey, `order-confirmation:${badOrder.id}`));
    assert.equal(failedEvent.attempts, 1);
    assert.equal(failedEvent.lastError, "Queue unavailable");
    assert.ok(failedEvent.failedAt);

    const goodOrder = await createOrder({
      email: testEmail,
      items: [{ productId: testProductId, quantity: 1 }],
    });
    await payOrder(goodOrder.id, "succeeded", randomUUID());

    const relayedKeys: string[] = [];
    await relayOutboxBatch(async (event) => {
      relayedKeys.push(event.dedupeKey);
    });

    assert.ok(relayedKeys.includes(`order-confirmation:${goodOrder.id}`));
    assert.equal(
      relayedKeys.includes(`order-confirmation:${badOrder.id}`),
      false,
    );
  });
});
