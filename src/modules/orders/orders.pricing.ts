// Pure order rules (no DB, no HTTP): stock, currency, coupon, discount and VAT. Shared by quote and create.
import { DomainError } from "../../errors.js";
import type { Customer, DiscountCoupon, Product } from "../../db/schema.js";

type Country = Customer["deliveryCountry"];

/** Only the customer fields pricing reads; any customer object with these fits. */
type PricingCustomer = Pick<Customer, "orderCurrency" | "deliveryCountry"> & {
  discountCoupons: Pick<
    DiscountCoupon,
    "code" | "expired" | "discountPercentage" | "category"
  >[];
};

/** Only the product fields pricing reads, with prices in the API's priceList shape. */
export type PricingProduct = Pick<
  Product,
  "id" | "name" | "category" | "inStock" | "allowSellingWhenOutOfStock"
> & {
  priceList: {
    gbpMinor: Product["priceGbpMinor"];
    eurMinor: Product["priceEurMinor"];
  };
};

/** Standard VAT rate per delivery country, in basis points (2000 = 20%). */
export const VAT_RATES_BPS: Record<Country, number> = { GB: 2000, IE: 2300 };

export const MAX_LINE_QUANTITY = 99;

/** An order rule the client broke; `field` points at the request field it relates to. */
export class OrderError extends DomainError {
  constructor(message: string, field?: "email" | "couponCode" | "items") {
    super(message, field);
  }
}

export interface OrderItemInput {
  productId: string;
  quantity: number;
}

interface PriceOrderInput {
  customer: PricingCustomer;
  couponCode?: string;
  items: OrderItemInput[];
  products: PricingProduct[];
  vatRatesBps?: Record<Country, number>;
}

export type PricedOrder = ReturnType<typeof priceOrder>;

/** Same product twice in one request becomes one line. */
export function mergeItems(items: OrderItemInput[]): OrderItemInput[] {
  const merged = new Map<string, number>();
  for (const { productId, quantity } of items)
    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  return [...merged].map(([productId, quantity]) => ({ productId, quantity }));
}

// Amounts are non-negative, so Math.round is round-half-up.
const percentOf = (amount: number, percent: number) =>
  Math.round((amount * percent) / 100);
const bpsOf = (amount: number, bps: number) =>
  Math.round((amount * bps) / 10_000);

export function priceOrder({
  customer,
  couponCode,
  items,
  products,
  vatRatesBps = VAT_RATES_BPS,
}: PriceOrderInput) {
  const currency = customer.orderCurrency;
  const vatRateBps = vatRatesBps[customer.deliveryCountry];

  const code = couponCode?.trim().toUpperCase() || null;
  const coupon = code
    ? customer.discountCoupons.find((c) => c.code === code)
    : undefined;
  if (code && (!coupon || coupon.expired))
    throw new OrderError("This coupon is not valid for your account.", "couponCode");

  const lines = mergeItems(items).map(({ productId, quantity }) => {
    const product = products.find((p) => p.id === productId);
    if (!product) throw new OrderError("Product not found.", "items");
    if (quantity > MAX_LINE_QUANTITY)
      throw new OrderError(
        `You can order at most ${MAX_LINE_QUANTITY} × ${product.name}.`,
        "items",
      );
    const unitPriceMinor =
      currency === "GBP" ? product.priceList.gbpMinor : product.priceList.eurMinor;
    if (unitPriceMinor === null)
      throw new OrderError(`${product.name} is not available in ${currency}.`, "items");
    if (quantity > product.inStock && !product.allowSellingWhenOutOfStock)
      throw new OrderError(
        `Only ${Math.max(product.inStock, 0)} × ${product.name} in stock.`,
        "items",
      );

    const netMinor = unitPriceMinor * quantity;
    const couponApplies =
      coupon && (coupon.category === null || coupon.category === product.category);
    const discountMinor = couponApplies
      ? percentOf(netMinor, coupon.discountPercentage)
      : 0;
    const vatMinor = bpsOf(netMinor - discountMinor, vatRateBps);
    return {
      productId,
      productName: product.name,
      category: product.category,
      quantity,
      unitPriceMinor,
      netMinor,
      discountMinor,
      vatMinor,
      totalMinor: netMinor - discountMinor + vatMinor,
    };
  });

  if (coupon && coupon.category !== null && !lines.some((l) => l.category === coupon.category))
    throw new OrderError(
      `${coupon.code} only applies to ${coupon.category} products.`,
      "couponCode",
    );

  const sum = (key: "netMinor" | "discountMinor" | "vatMinor" | "totalMinor") =>
    lines.reduce((total, line) => total + line[key], 0);

  return {
    currency,
    deliveryCountry: customer.deliveryCountry,
    vatRateBps,
    couponCode: coupon?.code ?? null,
    discountPercentage: coupon?.discountPercentage ?? null,
    lines,
    subtotalMinor: sum("netMinor"),
    discountMinor: sum("discountMinor"),
    vatMinor: sum("vatMinor"),
    totalMinor: sum("totalMinor"),
  };
}
