import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import { getProduct, listProducts } from "./products.service.js";

const idParam = z.object({ id: z.uuid("Invalid product id.") });

export const productsRoutes = new Hono()
  .get("/", defineHandler(() => listProducts()))
  .get(
    "/:id",
    defineHandler({ param: idParam })(async (c, { param }) => {
      const product = await getProduct(param.id);
      if (!product) return c.json({ error: "Product not found." }, 404);
      return product;
    }),
  );
