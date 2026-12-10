import { ConflictError } from "../../errors.js";
import type { Order } from "../../db/schema.js";

export type OrderStatus = Order["orderStatus"];
export type PaymentStatus = Order["paymentStatus"];

export type OrderEvent =
  | "payment_succeeded"
  | "payment_failed"
  | "expire"
  | "refund_requested"
  | "refund_succeeded"
  | "refund_failed";

export interface OrderState {
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
}

const TRANSITIONS: Record<
  PaymentStatus,
  Partial<Record<OrderEvent, OrderState>>
> = {
  pending: {
    payment_succeeded: { orderStatus: "confirmed", paymentStatus: "paid" },
    payment_failed: { orderStatus: "awaiting_payment", paymentStatus: "pending" },
    expire: { orderStatus: "cancelled", paymentStatus: "expired" },
  },
  paid: {
    refund_requested: { orderStatus: "confirmed", paymentStatus: "refund_pending" },
  },
  expired: {},
  refund_pending: {
    refund_succeeded: { orderStatus: "refunded", paymentStatus: "refunded" },
    refund_failed: { orderStatus: "confirmed", paymentStatus: "refund_failed" },
  },
  refunded: {},
  refund_failed: {
    refund_requested: { orderStatus: "confirmed", paymentStatus: "refund_pending" },
  },
};

function conflictMessage(paymentStatus: PaymentStatus, event: OrderEvent): string {
  if (event === "payment_succeeded" || event === "payment_failed") {
    if (paymentStatus === "paid") return "Order has already been paid.";
    if (paymentStatus === "expired")
      return "Order has expired and can no longer be paid.";
    if (paymentStatus === "refund_pending" || paymentStatus === "refunded" || paymentStatus === "refund_failed")
      return "Order has already been paid and cannot accept new payments.";
  }

  if (event === "refund_requested") {
    if (paymentStatus === "refund_pending") return "Refund is already in progress.";
    if (paymentStatus === "refunded") return "Order has already been refunded.";
    if (paymentStatus === "pending" || paymentStatus === "expired")
      return "Only paid orders can be refunded.";
  }

  return `Cannot apply ${event} when payment status is ${paymentStatus}.`;
}

export function transitionOrder(
  current: OrderState,
  event: OrderEvent,
): OrderState {
  const next = TRANSITIONS[current.paymentStatus]?.[event];
  if (!next) {
    throw new ConflictError(conflictMessage(current.paymentStatus, event));
  }
  return next;
}
