export const customerDtoSelection = {
  columns: { createdAt: false, updatedAt: false },
  with: {
    discountCoupons: {
      columns: {
        code: true,
        expired: true,
        discountPercentage: true,
        category: true,
      },
      orderBy: { code: "asc" },
    },
  },
} as const;
