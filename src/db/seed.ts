import { db } from "./index.js"
import { customers, discountCoupons, products } from "./schema.js"
import { seedCustomers, seedProducts } from "./seed-data.js"

// Upserts by id/code, so re-running refreshes seed rows without touching anything else (e.g. orders).
await db.transaction(async (tx) => {
  for (const { discountCoupons: coupons, ...customer } of seedCustomers) {
    const row = { ...customer, email: customer.email.trim().toLowerCase() }
    await tx.insert(customers).values(row).onConflictDoUpdate({ target: customers.id, set: row })

    for (const coupon of coupons) {
      const couponRow = { ...coupon, customerId: customer.id }
      await tx
        .insert(discountCoupons)
        .values(couponRow)
        .onConflictDoUpdate({
          target: [discountCoupons.customerId, discountCoupons.code],
          set: couponRow,
        })
    }
  }

  for (const { priceList, ...product } of seedProducts) {
    const row = {
      ...product,
      priceGbpMinor: priceList.gbpMinor ?? null,
      priceEurMinor: priceList.eurMinor ?? null,
    }
    await tx.insert(products).values(row).onConflictDoUpdate({ target: products.id, set: row })
  }
})

console.log(`Seeded ${seedCustomers.length} customers and ${seedProducts.length} products.`)
await db.$client.end()
