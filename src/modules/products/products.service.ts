import { asc, eq, inArray, sql } from "drizzle-orm";

import { db, type Tx } from "../../db/index.js";
import { products } from "../../db/schema.js";
import { productDtoSelection } from "./dto/products.dto.js";

export async function listProducts() {
  return db
    .select(productDtoSelection)
    .from(products)
    .orderBy(asc(products.name));
}

export async function getProduct(id: string) {
  const [product] = await db
    .select(productDtoSelection)
    .from(products)
    .where(eq(products.id, id));
  return product ?? null;
}

export async function findProductsForOrder(
  ids: string[],
  tx?: Tx,
) {
  const query = (tx ?? db)
    .select(productDtoSelection)
    .from(products)
    .where(inArray(products.id, ids))
    .orderBy(asc(products.id));
  return tx ? query.for("update") : query;
}

export async function reserveStock(
  tx: Tx,
  items: { productId: string; quantity: number }[],
) {
  for (const { productId, quantity } of items) {
    await tx
      .update(products)
      .set({ inStock: sql`${products.inStock} - ${quantity}` })
      .where(eq(products.id, productId));
  }
}
