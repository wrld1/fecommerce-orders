import { z } from "zod";

import { categoryEnum } from "../../../db/schema.js";

export const productIdParam = z.object({ id: z.uuid("Invalid product id.") });

const priceMinor = z.int().nonnegative().nullable();

export const productDto = z.object({
  id: z.uuid(),
  name: z.string(),
  shortDescription: z.string(),
  inStock: z.int(),
  allowSellingWhenOutOfStock: z.boolean(),
  category: z.enum(categoryEnum.enumValues).nullable(),
  priceList: z.object({ gbpMinor: priceMinor, eurMinor: priceMinor }),
});
