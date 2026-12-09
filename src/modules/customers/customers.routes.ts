import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import { NotFoundError } from "../../errors.js";
import {
  getCustomer,
  listCustomers,
  updateCustomerSettings,
} from "./customers.service.js";
import {
  customerDto,
  customerIdParam,
  customerSettingsBody,
} from "./dto/customers.dto.js";

export const customersRoutes = new Hono()
  .get(
    "/",
    defineHandler({ response: z.array(customerDto) })(() => listCustomers()),
  )
  .get(
    "/:id",
    defineHandler({ param: customerIdParam, response: customerDto })(
      async (c, { param }) => {
        const customer = await getCustomer(param.id);
        if (!customer) throw new NotFoundError("Customer not found.");
        return customer;
      },
    ),
  )
  .patch(
    "/:id",
    defineHandler({
      param: customerIdParam,
      json: customerSettingsBody,
      response: customerDto,
    })(async (c, { param, json }) => {
      const customer = await updateCustomerSettings(param.id, json);
      if (!customer) throw new NotFoundError("Customer not found.");
      return customer;
    }),
  );
