import { getColumns } from "drizzle-orm";

import { products } from "../../../db/schema.js";

const {
  createdAt,
  updatedAt,
  priceGbpMinor,
  priceEurMinor,
  ...productColumns
} = getColumns(products);

export const productDtoSelection = {
  ...productColumns,
  priceList: { gbpMinor: priceGbpMinor, eurMinor: priceEurMinor },
};
