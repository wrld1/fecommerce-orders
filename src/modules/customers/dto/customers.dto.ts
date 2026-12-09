import { z } from "zod";

import { categoryEnum, countryEnum, currencyEnum } from "../../../db/schema.js";

// ---- Request DTOs: what the API accepts ----

export const customerIdParam = z.object({ id: z.uuid("Invalid customer id.") });

export const customerSettingsBody = z
  .object({
    deliveryCountry: z.enum(countryEnum.enumValues),
    orderCurrency: z.enum(currencyEnum.enumValues),
  })
  .partial()
  .strict()
  .refine((s) => Object.keys(s).length > 0, "Nothing to update.");

// ---- Response DTOs: what the API returns ----

const couponDto = z.object({
  code: z.string(),
  expired: z.boolean(),
  discountPercentage: z.int().min(1).max(100),
  category: z.enum(categoryEnum.enumValues).nullable(),
});

export const customerDto = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  deliveryCountry: z.enum(countryEnum.enumValues),
  orderCurrency: z.enum(currencyEnum.enumValues),
  completedOrdersCount: z.int().nonnegative(),
  abandonedOrdersCount: z.int().nonnegative(),
  discountCoupons: z.array(couponDto),
});
