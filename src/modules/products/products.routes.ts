import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

import { getProduct, listProducts } from "./products.service.js";

const idParam = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
  if (!result.success) return c.json({ error: "Invalid product id." }, 400);
});

export const productsRoutes = new Hono()
  .get("/", async (c) => c.json(await listProducts()))
  .get("/:id", idParam, async (c) => {
    const product = await getProduct(c.req.valid("param").id);
    if (!product) return c.json({ error: "Product not found." }, 404);
    return c.json(product);
  });
