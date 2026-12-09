import { z } from "zod";

import {
  categoryEnum,
  countryEnum,
  currencyEnum,
  orderStatusEnum,
  paymentStatusEnum,
} from "../../../db/schema.js";
import { MAX_LINE_QUANTITY } from "../orders.pricing.js";

// ---- Request DTOs: what the API accepts ----

export const orderIdParam = z.object({ id: z.uuid("Invalid order id.") });

const email = z.string().trim().pipe(z.email("Enter a valid email address."));

export const listOrdersQuery = z.object({
  email,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createOrderBody = z.object({
  email,
  couponCode: z.string().trim().max(32, "Coupon code is too long.").optional(),
  items: z
    .array(
      z.object({
        productId: z.uuid("Invalid product id."),
        quantity: z.int().min(1).max(MAX_LINE_QUANTITY),
      }),
    )
    .min(1, "Add at least one product.")
    .max(50, "Too many products in one order."),
});

export type CreateOrderInput = z.infer<typeof createOrderBody>;

// ---- Response DTOs: what the API returns ----

const minor = z.int().nonnegative();

const orderLineDto = z.object({
  productId: z.uuid(),
  productName: z.string(),
  category: z.enum(categoryEnum.enumValues).nullable(),
  quantity: z.int().positive(),
  unitPriceMinor: minor,
  netMinor: minor,
  discountMinor: minor,
  vatMinor: minor,
  totalMinor: minor,
});

/** The API contract for a priced draft order (checkout preview). */
export const quoteDto = z.object({
  currency: z.enum(currencyEnum.enumValues),
  deliveryCountry: z.enum(countryEnum.enumValues),
  vatRateBps: z.int().nonnegative(), // basis points: 2000 = 20%
  couponCode: z.string().nullable(),
  discountPercentage: z.int().nullable(),
  lines: z.array(orderLineDto),
  subtotalMinor: minor,
  discountMinor: minor,
  vatMinor: minor,
  totalMinor: minor,
});

/** The API contract for a saved order; fields not listed here are stripped from responses. */
export const orderDto = quoteDto.extend({
  id: z.uuid(),
  customer: z.object({ name: z.string(), email: z.email() }),
  orderStatus: z.enum(orderStatusEnum.enumValues),
  paymentStatus: z.enum(paymentStatusEnum.enumValues),
  createdAt: z.date(), // Date from the DB; serialised as an ISO string in JSON
  expiresAt: z.date(),
});
