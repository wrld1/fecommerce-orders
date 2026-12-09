import { asc, eq, inArray, sql } from "drizzle-orm";

import { db, type Tx } from "../../db/index.js";
import { products } from "../../db/schema.js";
import { toProductDto, type ProductDto } from "./dto/products.dto.js";

export async function listProducts(): Promise<ProductDto[]> {
  const rows = await db.select().from(products).orderBy(asc(products.name));
  return rows.map(toProductDto);
}

export async function getProduct(id: string): Promise<ProductDto | null> {
  const [row] = await db.select().from(products).where(eq(products.id, id));
  return row ? toProductDto(row) : null;
}

/** Given a transaction, locks the rows until commit so concurrent orders can't oversell. */
export async function findProductsForOrder(
  ids: string[],
  tx?: Tx,
): Promise<ProductDto[]> {
  const query = (tx ?? db)
    .select()
    .from(products)
    .where(inArray(products.id, ids))
    // Fixed lock order avoids deadlocks between two orders for the same products.
    .orderBy(asc(products.id));
  const rows = tx ? await query.for("update") : await query;
  return rows.map(toProductDto);
}

/** Can go negative for products that allow selling out of stock (backorders). */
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
