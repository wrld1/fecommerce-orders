import type {
  Customer,
  DiscountCoupon,
  Order,
  Product,
} from "../../../db/schema.js";
import type { priceOrder } from "../orders.pricing.js";

export type Country = Customer["deliveryCountry"];

export type PricingCustomer = Pick<
  Customer,
  "orderCurrency" | "deliveryCountry"
> & {
  discountCoupons: Pick<
    DiscountCoupon,
    "code" | "expired" | "discountPercentage" | "category"
  >[];
};

export type PricingProduct = Pick<
  Product,
  "id" | "name" | "category" | "inStock" | "allowSellingWhenOutOfStock"
> & {
  priceList: {
    gbpMinor: Product["priceGbpMinor"];
    eurMinor: Product["priceEurMinor"];
  };
};

export interface OrderItemInput {
  productId: string;
  quantity: number;
}

export interface PriceOrderInput {
  customer: PricingCustomer;
  couponCode?: string;
  items: OrderItemInput[];
  products: PricingProduct[];
  vatRatesBps?: Record<Country, number>;
}

export type PricedOrder = ReturnType<typeof priceOrder>;

export type OrderStatus = Order["orderStatus"];
export type PaymentStatus = Order["paymentStatus"];

export type OrderEvent =
  | "payment_succeeded"
  | "payment_failed"
  | "expire"
  | "refund_requested"
  | "refund_succeeded"
  | "refund_failed";

export interface OrderState {
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
}
