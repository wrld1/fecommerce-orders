import { z } from "zod";

import { MAX_LINE_QUANTITY } from "./orders.pricing.js";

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
