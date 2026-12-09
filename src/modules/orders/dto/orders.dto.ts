import type { Order, OrderLine } from "../../../db/schema.js";
import type { PricedOrder } from "../orders.pricing.js";

export type QuoteDto = ReturnType<typeof toQuoteDto>;
export type OrderDto = ReturnType<typeof toOrderDto>;

// Stored as basis points (integer), sent as a fraction: 2000 -> 0.2.
const toVatRate = (bps: number) => bps / 10_000;

export const toQuoteDto = ({ vatRateBps, ...quote }: PricedOrder) => ({
  ...quote,
  vatRate: toVatRate(vatRateBps),
});

export const toOrderDto = ({
  customerId,
  updatedAt,
  vatRateBps,
  customer,
  lines,
  ...order
}: Order & {
  customer: { name: string; email: string };
  lines: OrderLine[];
}) => ({
  ...order,
  vatRate: toVatRate(vatRateBps),
  customerName: customer.name,
  customerEmail: customer.email,
  lines: lines.map(({ id, orderId, ...line }) => line),
});
