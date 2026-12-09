import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import { MAX_LINE_QUANTITY } from "./orders.pricing.js";
import {
  createOrder,
  getOrder,
  listOrdersByEmail,
  quoteOrder,
} from "./orders.service.js";

const idParam = z.object({ id: z.uuid("Invalid order id.") });

const email = z.string().trim().pipe(z.email("Enter a valid email address."));

// shortcut: no auth, so anyone who knows an email can list its orders; scope to the signed-in customer once auth exists.
const listQuery = z.object({
  email,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

// Only ids and quantities come from the client: prices, VAT and totals are always computed here.
const orderBody = z.object({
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

// OrderError (a DomainError) thrown by the service becomes a 422 in the global onError.
export const ordersRoutes = new Hono()
  .get(
    "/",
    defineHandler({ query: listQuery })((c, { query: { email, ...page } }) =>
      listOrdersByEmail(email, page),
    ),
  )
  .post(
    "/quote",
    defineHandler({ json: orderBody })((c, { json }) => quoteOrder(json)),
  )
  .post(
    "/",
    defineHandler({ json: orderBody })(async (c, { json }) => {
      const order = await createOrder(json);
      c.status(201);
      return order;
    }),
  )
  .get(
    "/:id",
    defineHandler({ param: idParam })(async (c, { param }) => {
      const order = await getOrder(param.id);
      if (!order) return c.json({ error: "Order not found." }, 404);
      return order;
    }),
  );
