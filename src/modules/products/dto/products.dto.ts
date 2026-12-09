import type { Product } from "../../../db/schema.js";

export type ProductDto = ReturnType<typeof toProductDto>;

export const toProductDto = ({
  createdAt,
  updatedAt,
  priceGbpMinor,
  priceEurMinor,
  ...product
}: Product) => ({
  ...product,
  priceList: { gbpMinor: priceGbpMinor, eurMinor: priceEurMinor },
});
