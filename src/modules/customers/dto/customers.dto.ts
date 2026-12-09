import type { Customer, DiscountCoupon } from "../../../db/schema.js";

export type CustomerDto = ReturnType<typeof toCustomerDto>;

const toCouponDto = (c: DiscountCoupon) => ({
  code: c.code,
  expired: c.expired,
  discountPercentage: c.discountPercentage,
  category: c.category,
});

export const toCustomerDto = ({
  createdAt,
  updatedAt,
  discountCoupons,
  ...customer
}: Customer & { discountCoupons: DiscountCoupon[] }) => ({
  ...customer,
  discountCoupons: discountCoupons.map(toCouponDto),
});
