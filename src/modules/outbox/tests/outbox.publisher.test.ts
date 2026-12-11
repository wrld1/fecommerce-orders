import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createOutboxPublisher, toBullMqJobId } from "../../../queue.js";

describe("outbox BullMQ publisher", () => {
  it("sanitizes colons in BullMQ job IDs", () => {
    assert.equal(
      toBullMqJobId("order-confirmation:123:retry"),
      "order-confirmation_123_retry",
    );
    assert.equal(toBullMqJobId("order-refund:abc:def").includes(":"), false);
  });

  it("routes confirmation emails and refund requests to the right queues with sanitized jobIds", async () => {
    const emailCalls: unknown[][] = [];
    const refundCalls: unknown[][] = [];

    const publish = createOutboxPublisher(
      {
        add: async (...args: unknown[]) => {
          emailCalls.push(args);
          return {} as never;
        },
      },
      {
        add: async (...args: unknown[]) => {
          refundCalls.push(args);
          return {} as never;
        },
      },
    );

    await publish({
      eventType: "order_confirmation_email",
      dedupeKey: "order-confirmation:ord-1",
      payload: { orderId: "ord-1" },
    });

    await publish({
      eventType: "order_refund_requested",
      dedupeKey: "order-refund:ord-1:key-1",
      payload: { orderId: "ord-1" },
    });

    assert.deepEqual(emailCalls, [
      [
        "send-order-confirmation",
        { orderId: "ord-1" },
        { jobId: "order-confirmation_ord-1" },
      ],
    ]);
    assert.deepEqual(refundCalls, [
      [
        "process-order-refund",
        { orderId: "ord-1" },
        { jobId: "order-refund_ord-1_key-1" },
      ],
    ]);
  });
});
