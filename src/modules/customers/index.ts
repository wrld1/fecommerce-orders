// Public API of the customers module: other modules import from here, never from its internal files.
export { customersRoutes } from "./customers.routes.js";
export {
  getCustomer,
  listCustomers,
  updateCustomerSettings,
  type CustomerDto,
} from "./customers.service.js";
