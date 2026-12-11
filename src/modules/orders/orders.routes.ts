import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import { NotFoundError } from "../../errors.js";
import {
  createOrderBody,
  listOrdersQuery,
  orderDto,
  orderIdParam,
  payOrderBody,
  payOrderHeader,
  quoteDto,
} from "./dto/orders.dto.js";
import {
  createOrder,
  getOrder,
  listOrdersByEmail,
  payOrder,
  quoteOrder,
} from "./orders.service.js";
import { requestRefund } from "./orders.refunds.js";

export const ordersRoutes = new Hono()
  .get(
    "/",
    defineHandler({ query: listOrdersQuery, response: z.array(orderDto) })(
      (c, { query: { email, ...page } }) => listOrdersByEmail(email, page),
    ),
  )
  .post(
    "/quote",
    defineHandler({ json: createOrderBody, response: quoteDto })(
      (c, { json }) => quoteOrder(json),
    ),
  )
  .post(
    "/",
    defineHandler({ json: createOrderBody, response: orderDto })(
      async (c, { json }) => {
        const order = await createOrder(json);
        c.status(201);
        return order;
      },
    ),
  )
  .get(
    "/:id",
    defineHandler({ param: orderIdParam, response: orderDto })(
      async (c, { param }) => {
        const order = await getOrder(param.id);
        if (!order) throw new NotFoundError("Order not found.");
        return order;
      },
    ),
  )
  .post(
    "/:id/payments",
    defineHandler({
      param: orderIdParam,
      header: payOrderHeader,
      json: payOrderBody,
      response: orderDto,
    })((c, { param, header, json }) =>
      payOrder(param.id, json.outcome, header["idempotency-key"]),
    ),
  )
  .post(
    "/:id/refunds",
    defineHandler({
      param: orderIdParam,
      header: payOrderHeader,
      response: orderDto,
    })((c, { param, header }) =>
      requestRefund(param.id, header["idempotency-key"]),
    ),
  );
