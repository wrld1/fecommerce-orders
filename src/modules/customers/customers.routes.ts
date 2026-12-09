import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import { countryEnum, currencyEnum } from "../../db/schema.js";
import {
  getCustomer,
  listCustomers,
  updateCustomerSettings,
} from "./customers.service.js";

const idParam = z.object({ id: z.uuid("Invalid customer id.") });

const settingsBody = z
  .object({
    deliveryCountry: z.enum(countryEnum.enumValues),
    orderCurrency: z.enum(currencyEnum.enumValues),
  })
  .partial()
  .strict()
  .refine((s) => Object.keys(s).length > 0, "Nothing to update.");

export const customersRoutes = new Hono()
  .get("/", defineHandler(() => listCustomers()))
  .get(
    "/:id",
    defineHandler({ param: idParam })(async (c, { param }) => {
      const customer = await getCustomer(param.id);
      if (!customer) return c.json({ error: "Customer not found." }, 404);
      return customer;
    }),
  )
  .patch(
    "/:id",
    defineHandler({ param: idParam, json: settingsBody })(
      async (c, { param, json }) => {
        const customer = await updateCustomerSettings(param.id, json);
        if (!customer) return c.json({ error: "Customer not found." }, 404);
        return customer;
      },
    ),
  );
