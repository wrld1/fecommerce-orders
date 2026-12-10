import { asc, eq, getColumns, inArray, sql } from "drizzle-orm";

import { db, type Tx } from "../../db/index.js";
import { products } from "../../db/schema.js";

const {
  createdAt,
  updatedAt,
  priceGbpMinor,
  priceEurMinor,
  ...baseColumns
} = getColumns(products);

const productColumns = {
  ...baseColumns,
  priceList: { gbpMinor: priceGbpMinor, eurMinor: priceEurMinor },
};

export async function listProducts() {
  return db
    .select(productColumns)
    .from(products)
    .orderBy(asc(products.name));
}

export async function getProduct(id: string) {
  const [product] = await db
    .select(productColumns)
    .from(products)
    .where(eq(products.id, id));
  return product ?? null;
}

export async function findProductsForOrder(
  ids: string[],
  tx?: Tx,
) {
  const query = (tx ?? db)
    .select(productColumns)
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

export async function releaseStock(
  tx: Tx,
  items: { productId: string; quantity: number }[],
) {
  const byProduct = new Map<string, number>();
  for (const { productId, quantity } of items) {
    byProduct.set(productId, (byProduct.get(productId) ?? 0) + quantity);
  }
  const sorted = [...byProduct.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  for (const [productId, quantity] of sorted) {
    await tx
      .update(products)
      .set({ inStock: sql`${products.inStock} + ${quantity}` })
      .where(eq(products.id, productId));
  }
}
