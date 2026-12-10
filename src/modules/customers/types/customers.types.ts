import type { Customer } from "../../../db/schema.js";

export type CustomerSettings = Partial<
  Pick<Customer, "deliveryCountry" | "orderCurrency">
>;
