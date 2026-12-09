import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import { NotFoundError } from "../../errors.js";
import { productDto, productIdParam } from "./dto/products.dto.js";
import { getProduct, listProducts } from "./products.service.js";

export const productsRoutes = new Hono()
  .get(
    "/",
    defineHandler({ response: z.array(productDto) })(() => listProducts()),
  )
  .get(
    "/:id",
    defineHandler({ param: productIdParam, response: productDto })(
      async (c, { param }) => {
        const product = await getProduct(param.id);
        if (!product) throw new NotFoundError("Product not found.");
        return product;
      },
    ),
  );
