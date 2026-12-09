import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import {
  createOrderBody,
  listOrdersQuery,
  orderIdParam,
} from "./orders.schemas.js";
import {
  createOrder,
  getOrder,
  listOrdersByEmail,
  quoteOrder,
} from "./orders.service.js";

export const ordersRoutes = new Hono()
  .get(
    "/",
    defineHandler({ query: listOrdersQuery })(
      (c, { query: { email, ...page } }) => listOrdersByEmail(email, page),
    ),
  )
  .post(
    "/quote",
    defineHandler({ json: createOrderBody })((c, { json }) => quoteOrder(json)),
  )
  .post(
    "/",
    defineHandler({ json: createOrderBody })(async (c, { json }) => {
      const order = await createOrder(json);
      c.status(201);
      return order;
    }),
  )
  .get(
    "/:id",
    defineHandler({ param: orderIdParam })(async (c, { param }) => {
      const order = await getOrder(param.id);
      if (!order) return c.json({ error: "Order not found." }, 404);
      return order;
    }),
  );
