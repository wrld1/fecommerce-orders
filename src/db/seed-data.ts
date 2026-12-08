// Initial data in the shape given by the assessment brief (§6.1, §6.2).
// Replace these arrays with the provided initial data; seed.ts maps it onto the tables.

type Category = "furniture" | "electronics" | null

export interface SeedCustomer {
  id: string
  name: string
  email: string
  deliveryCountry: "GB" | "IE"
  orderCurrency: "GBP" | "EUR"
  completedOrdersCount: number
  abandonedOrdersCount: number
  discountCoupons: {
    code: string
    expired: boolean
    discountPercentage: number
    category: Category
  }[]
}

export interface SeedProduct {
  id: string
  name: string
  shortDescription: string
  inStock: number
  allowSellingWhenOutOfStock: boolean
  category: Category
  priceList: { gbpMinor?: number; eurMinor?: number }
}

export const seedCustomers: SeedCustomer[] = [
  {
    id: "2be4205e-6146-4fd6-8d64-62566cc5a638",
    name: "Alice Smith",
    email: "alice@example.com",
    deliveryCountry: "GB",
    orderCurrency: "GBP",
    completedOrdersCount: 3,
    abandonedOrdersCount: 1,
    discountCoupons: [
      { code: "WELCOME10", expired: false, discountPercentage: 10, category: null },
      { code: "FURN20", expired: false, discountPercentage: 20, category: "furniture" },
      { code: "OLD5", expired: true, discountPercentage: 5, category: null },
    ],
  },
  {
    id: "c6e6f7ba-35ca-4fe6-a558-5eb54b3e7775",
    name: "Seán Murphy",
    email: "sean@example.ie",
    deliveryCountry: "IE",
    orderCurrency: "EUR",
    completedOrdersCount: 0,
    abandonedOrdersCount: 0,
    discountCoupons: [
      { code: "ELEC15", expired: false, discountPercentage: 15, category: "electronics" },
    ],
  },
]

export const seedProducts: SeedProduct[] = [
  {
    id: "9980c78a-0642-4782-b9b4-cb8d8d03bd7e",
    name: "Oak Desk",
    shortDescription: "Solid oak desk, 140 × 70 cm.",
    inStock: 5,
    allowSellingWhenOutOfStock: false,
    category: "furniture",
    priceList: { gbpMinor: 34900, eurMinor: 39900 },
  },
  {
    id: "aad73fb3-54a8-48cc-ac89-d38f08c7b386",
    name: "Ergonomic Chair",
    shortDescription: "Adjustable mesh office chair.",
    inStock: 0,
    allowSellingWhenOutOfStock: true,
    category: "furniture",
    priceList: { gbpMinor: 19999, eurMinor: 22999 },
  },
  {
    id: "1448f6f0-d5f2-4444-89a7-0918d81624b8",
    name: '27" Monitor',
    shortDescription: "QHD IPS monitor with USB-C.",
    inStock: 12,
    allowSellingWhenOutOfStock: false,
    category: "electronics",
    priceList: { gbpMinor: 27999, eurMinor: 31999 },
  },
  {
    id: "7c94e21d-3975-4ddf-80d9-ef0b9e971469",
    name: "Mechanical Keyboard",
    shortDescription: "Hot-swappable, tactile switches.",
    inStock: 0,
    allowSellingWhenOutOfStock: false,
    category: "electronics",
    priceList: { gbpMinor: 8999, eurMinor: 9999 },
  },
  {
    id: "36865642-a022-4340-a2d7-8bbe03aa8350",
    name: "Desk Lamp",
    shortDescription: "Dimmable LED lamp.",
    inStock: 30,
    allowSellingWhenOutOfStock: false,
    category: null,
    priceList: { gbpMinor: 2499 },
  },
  {
    id: "82572bfe-b98e-4ceb-b928-a135ba93108c",
    name: "Notebook Set",
    shortDescription: "Three A5 dotted notebooks.",
    inStock: 100,
    allowSellingWhenOutOfStock: false,
    category: null,
    priceList: { gbpMinor: 1299, eurMinor: 1499 },
  },
]
