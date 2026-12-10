import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConflictError } from "../../../errors.js";
import { transitionOrder } from "../orders.state.js";

describe("transitionOrder", () => {
  it("allows valid payment, expiry and refund transitions", () => {
    const pending = {
      orderStatus: "awaiting_payment",
      paymentStatus: "pending",
    } as const;

    assert.deepEqual(transitionOrder(pending, "payment_failed"), pending);
    assert.deepEqual(transitionOrder(pending, "payment_succeeded"), {
      orderStatus: "confirmed",
      paymentStatus: "paid",
    });
    assert.deepEqual(transitionOrder(pending, "expire"), {
      orderStatus: "cancelled",
      paymentStatus: "expired",
    });

    const paid = { orderStatus: "confirmed", paymentStatus: "paid" } as const;
    assert.deepEqual(transitionOrder(paid, "refund_requested"), {
      orderStatus: "confirmed",
      paymentStatus: "refund_pending",
    });

    const refundPending = {
      orderStatus: "confirmed",
      paymentStatus: "refund_pending",
    } as const;
    assert.deepEqual(transitionOrder(refundPending, "refund_succeeded"), {
      orderStatus: "refunded",
      paymentStatus: "refunded",
    });
    assert.deepEqual(transitionOrder(refundPending, "refund_failed"), {
      orderStatus: "confirmed",
      paymentStatus: "refund_failed",
    });

    const refundFailed = {
      orderStatus: "confirmed",
      paymentStatus: "refund_failed",
    } as const;
    assert.deepEqual(transitionOrder(refundFailed, "refund_requested"), {
      orderStatus: "confirmed",
      paymentStatus: "refund_pending",
    });
  });

  it("rejects invalid transitions with ConflictError", () => {
    const paid = { orderStatus: "confirmed", paymentStatus: "paid" } as const;
    const expired = {
      orderStatus: "cancelled",
      paymentStatus: "expired",
    } as const;
    const pending = {
      orderStatus: "awaiting_payment",
      paymentStatus: "pending",
    } as const;
    const refundPending = {
      orderStatus: "confirmed",
      paymentStatus: "refund_pending",
    } as const;
    const refunded = {
      orderStatus: "refunded",
      paymentStatus: "refunded",
    } as const;

    assert.throws(
      () => transitionOrder(paid, "payment_succeeded"),
      ConflictError,
    );
    assert.throws(
      () => transitionOrder(expired, "payment_succeeded"),
      ConflictError,
    );
    assert.throws(() => transitionOrder(paid, "expire"), ConflictError);
    assert.throws(
      () => transitionOrder(pending, "refund_requested"),
      ConflictError,
    );
    assert.throws(
      () => transitionOrder(refundPending, "refund_requested"),
      ConflictError,
    );
    assert.throws(
      () => transitionOrder(refunded, "refund_requested"),
      ConflictError,
    );
  });
});
