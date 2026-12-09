import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ProductDto } from "../products/index.js";
import { OrderError, priceOrder } from "./orders.pricing.js";

const product = (overrides: Partial<ProductDto> = {}): ProductDto => ({
  id: "chair",
  name: "Chair",
  shortDescription: "",
  inStock: 10,
  allowSellingWhenOutOfStock: false,
  category: "furniture",
  priceList: { gbpMinor: 1000, eurMinor: 1200 },
  ...overrides,
});

const gbCustomer = {
  orderCurrency: "GBP" as const,
  deliveryCountry: "GB" as const,
  discountCoupons: [
    { code: "ALL10", expired: false, discountPercentage: 10, category: null },
    { code: "FURN20", expired: false, discountPercentage: 20, category: "furniture" as const },
    { code: "ELEC15", expired: false, discountPercentage: 15, category: "electronics" as const },
    { code: "OLD5", expired: true, discountPercentage: 5, category: null },
  ],
};

const rejects = (fn: () => unknown, field: OrderError["field"]) =>
  assert.throws(fn, (err) => err instanceof OrderError && err.field === field);

describe("priceOrder", () => {
  it("prices in the customer's currency with their country's VAT", () => {
    const gb = priceOrder({
      customer: gbCustomer,
      items: [{ productId: "chair", quantity: 2 }],
      products: [product()],
    });
    assert.equal(gb.currency, "GBP");
    assert.equal(gb.subtotalMinor, 2000);
    assert.equal(gb.vatMinor, 400); // 20%
    assert.equal(gb.totalMinor, 2400);

    const ie = priceOrder({
      customer: { ...gbCustomer, orderCurrency: "EUR", deliveryCountry: "IE" },
      items: [{ productId: "chair", quantity: 1 }],
      products: [product()],
    });
    assert.equal(ie.currency, "EUR");
    assert.equal(ie.subtotalMinor, 1200);
    assert.equal(ie.vatMinor, 276); // 23%
  });

  it("applies the discount before VAT, rounding half up", () => {
    const quote = priceOrder({
      customer: gbCustomer,
      couponCode: " all10 ",
      items: [{ productId: "chair", quantity: 1 }],
      products: [product({ priceList: { gbpMinor: 1005, eurMinor: null } })],
    });
    const [line] = quote.lines;
    assert.equal(line.discountMinor, 101); // 100.5 -> 101
    assert.equal(line.vatMinor, 181); // (1005 - 101) * 20% = 180.8 -> 181
    assert.equal(line.totalMinor, 1005 - 101 + 181);
    assert.equal(quote.couponCode, "ALL10");
  });

  it("applies a category coupon only to matching lines", () => {
    const quote = priceOrder({
      customer: gbCustomer,
      couponCode: "FURN20",
      items: [
        { productId: "chair", quantity: 1 },
        { productId: "lamp", quantity: 1 },
      ],
      products: [product(), product({ id: "lamp", name: "Lamp", category: null })],
    });
    assert.deepEqual(
      quote.lines.map((l) => l.discountMinor),
      [200, 0],
    );
  });

  it("rejects expired, unknown and non-matching coupons", () => {
    const base = { customer: gbCustomer, items: [{ productId: "chair", quantity: 1 }], products: [product()] };
    rejects(() => priceOrder({ ...base, couponCode: "OLD5" }), "couponCode");
    rejects(() => priceOrder({ ...base, couponCode: "NOPE" }), "couponCode");
    rejects(() => priceOrder({ ...base, couponCode: "ELEC15" }), "couponCode");
  });

  it("rejects missing price, missing product and insufficient stock", () => {
    const one = [{ productId: "chair", quantity: 1 }];
    rejects(
      () => priceOrder({ customer: gbCustomer, items: one, products: [product({ priceList: { gbpMinor: null, eurMinor: 1 } })] }),
      "items",
    );
    rejects(() => priceOrder({ customer: gbCustomer, items: one, products: [] }), "items");
    rejects(
      () => priceOrder({ customer: gbCustomer, items: [{ productId: "chair", quantity: 11 }], products: [product()] }),
      "items",
    );
  });

  it("allows overselling when the product permits it", () => {
    const quote = priceOrder({
      customer: gbCustomer,
      items: [{ productId: "chair", quantity: 5 }],
      products: [product({ inStock: 0, allowSellingWhenOutOfStock: true })],
    });
    assert.equal(quote.lines[0].quantity, 5);
  });

  it("merges duplicate items into one line", () => {
    const quote = priceOrder({
      customer: gbCustomer,
      items: [
        { productId: "chair", quantity: 2 },
        { productId: "chair", quantity: 3 },
      ],
      products: [product()],
    });
    assert.equal(quote.lines.length, 1);
    assert.equal(quote.lines[0].quantity, 5);
  });
});
