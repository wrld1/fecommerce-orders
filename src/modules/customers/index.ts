// Public API of the customers module: other modules import from here, never from its internal files.
export { customersRoutes } from "./customers.routes.js";
export {
  findCustomerByEmail,
  getCustomer,
  listCustomers,
  updateCustomerSettings,
} from "./customers.service.js";
export type { CustomerDto } from "./dto/customers.dto.js";
