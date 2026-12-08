import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { countryEnum, currencyEnum } from "../../db/schema.js";
import {
  getCustomer,
  listCustomers,
  updateCustomerSettings,
} from "./customers.service.js";

const idParam = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
  if (!result.success) return c.json({ error: "Invalid customer id." }, 400);
});

const settingsBody = zValidator(
  "json",
  z
    .object({
      deliveryCountry: z.enum(countryEnum.enumValues),
      orderCurrency: z.enum(currencyEnum.enumValues),
    })
    .partial()
    .strict()
    .refine((s) => Object.keys(s).length > 0, "Nothing to update."),
  (result, c) => {
    if (!result.success) {
      const issue = result.error.issues[0];
      return c.json({ error: issue.message, field: issue.path[0] }, 400);
    }
  },
);

export const customersRoutes = new Hono()
  .get("/", async (c) => c.json(await listCustomers()))
  .get("/:id", idParam, async (c) => {
    const customer = await getCustomer(c.req.valid("param").id);
    if (!customer) return c.json({ error: "Customer not found." }, 404);
    return c.json(customer);
  })
  .patch("/:id", idParam, settingsBody, async (c) => {
    const customer = await updateCustomerSettings(
      c.req.valid("param").id,
      c.req.valid("json"),
    );
    if (!customer) return c.json({ error: "Customer not found." }, 404);
    return c.json(customer);
  });
