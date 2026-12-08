import { asc, eq } from "drizzle-orm";

import { db } from "../../db/index.js";
import { products, type Product } from "../../db/schema.js";

export type ProductDto = ReturnType<typeof toProductDto>;

const toProductDto = ({
  createdAt,
  updatedAt,
  priceGbpMinor,
  priceEurMinor,
  ...product
}: Product) => ({
  ...product,
  priceList: { gbpMinor: priceGbpMinor, eurMinor: priceEurMinor },
});

export async function listProducts(): Promise<ProductDto[]> {
  const rows = await db.select().from(products).orderBy(asc(products.name));
  return rows.map(toProductDto);
}

export async function getProduct(id: string): Promise<ProductDto | null> {
  const [row] = await db.select().from(products).where(eq(products.id, id));
  return row ? toProductDto(row) : null;
}
