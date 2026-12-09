
export const orderDtoSelection = {
  columns: { customerId: false, updatedAt: false },
  with: {
    customer: { columns: { name: true, email: true } },
    lines: { columns: { id: false, orderId: false }, orderBy: { id: "asc" } },
  },
} as const;

