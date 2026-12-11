# fecommerce-orders

Orders module backend built with **Node.js, TypeScript, Hono, Drizzle ORM, PostgreSQL, and Redis / BullMQ**.

* Frontend repository: [`fecommerce`](https://github.com/wrld1/fecommerce)
* Architecture, technical decisions, production readiness & AI summary: [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## Prerequisites

* **Node.js 22+**
* **Docker Desktop** (for PostgreSQL 17, Redis 8 with AOF persistence, and RedisInsight)

---

## Local Setup & Startup

```sh
npm install
cp .env.example .env
npm run services:up   # start Postgres (5435), Redis (6379), RedisInsight (5540)
npm run db:migrate    # apply Drizzle migrations in ./drizzle
npm run db:seed       # seed initial customers, coupons, and products
```

Start the API and background worker in separate terminals:

```sh
# Terminal 1 — HTTP API (http://localhost:3000)
npm run dev

# Terminal 2 — Background Worker (expiry sweeper, outbox relay, BullMQ email & refund queues)
npm run worker
```

*(Then start the frontend in `../fecommerce` with `npm run dev` on `http://localhost:5173`.)*

### Production Build Run (Local)

```sh
npm run build         # compiles src/ to dist/ (excludes test files)
npm start             # runs dist/index.js
npm run start:worker  # runs dist/worker.js
```

---

## Seeded Test Data

Re-running `npm run db:seed` safely upserts initial data from [`src/db/seed-data.ts`](src/db/seed-data.ts):

* **Customers:**
  * `alice@example.com` — `GB` / `GBP` (coupons: `WELCOME10` 10% all, `FURN20` 20% furniture, `OLD5` expired)
  * `sean@example.ie` — `IE` / `EUR` (coupon: `ELEC15` 15% electronics)
* **Products:** Mix of in-stock (`Oak Desk`, `27" Monitor`, `Notebook Set`), backorder (`Ergonomic Chair`), out-of-stock (`Mechanical Keyboard`), and `GBP`-only (`Desk Lamp`, unavailable in `EUR`).

---

## Environment Variables

Copy `.env.example` to `.env`. Defaults work out of the box:

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `postgres://fena:fena@localhost:5435/fena_orders` | PostgreSQL connection string |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string (rate limiter + BullMQ) |
| `PORT` | `3000` | HTTP API port |
| `TRUST_PROXY` | `true` | Read client IP from `X-Forwarded-For` (needed behind Vite/LB) |
| `ORDER_PAYMENT_TTL_MS` | `600000` | Payment expiry window (10 minutes) |
| `ORDER_EXPIRY_POLL_MS` | `10000` | Expiry sweeper interval in ms |
| `OUTBOX_POLL_MS` | `1000` | Outbox-to-BullMQ relay interval in ms |
| `EMAIL_MAX_ATTEMPTS` | `5` | Max BullMQ retries before marking email `dead_letter` |
| `EMAIL_BACKOFF_MS` | `1000` | Initial exponential backoff delay for email retries |
| `EMAIL_FAIL_RATE` | `0` | Probability (`0`–`1`) of simulated email provider failure |
| `REFUND_MAX_ATTEMPTS` | `3` | Max BullMQ retries before marking order `refund_failed` |
| `REFUND_BACKOFF_MS` | `1000` | Initial exponential backoff delay for refund retries |
| `REFUND_PROCESSING_DELAY_MS` | `1500` | Simulated async refund processing delay |
| `REFUND_FAIL_RATE` | `0` | Probability (`0`–`1`) of simulated refund failure |

### Demo Recipes

* **Fast expiry demo:** set `ORDER_PAYMENT_TTL_MS=30000` and `ORDER_EXPIRY_POLL_MS=5000` in `.env`, create an order, and watch it expire after 30s (stock returns automatically).
* **Email retry & dead-letter demo:** set `EMAIL_FAIL_RATE=1`, pay an order, watch exponential backoff retries move the email to `dead_letter` (order stays `paid`), set `EMAIL_FAIL_RATE=0`, restart `npm run worker`, and click **Retry email** in the UI (or `POST /api/notifications/emails/:id/retry`).
* **Refund failure & retry demo:** set `REFUND_FAIL_RATE=1`, request a refund, watch it settle into `refund_failed`, reset `REFUND_FAIL_RATE=0`, restart the worker, and click **Retry full refund**.

---

## API Endpoints

* `GET /health` — PostgreSQL & Redis health check
* `GET /api/products`, `GET /api/products/:id` — Read-only product catalogue
* `GET /api/customers`, `GET /api/customers/:id`, `PATCH /api/customers/:id` — Customer lookup & delivery/currency settings
* `POST /api/orders/quote` — Server-side order pricing preview
* `POST /api/orders` — Create order & reserve stock (`10m` expiry)
* `GET /api/orders?email=...`, `GET /api/orders/:id` — Paginated order list & detail
* `POST /api/orders/:id/payments` — Simulate `succeeded` / `failed` payment (`Idempotency-Key` supported)
* `POST /api/orders/:id/refunds` — Request full refund (`Idempotency-Key` supported)
* `GET /api/notifications/emails`, `POST /api/notifications/emails/:id/retry` — Inspect simulated confirmation emails & retry `dead_letter` jobs

---

## Tests & Scripts

```sh
npm test         # 30 unit & Postgres integration tests across 8 suites
npm run typecheck
npm run build
npm run db:studio
npm run services:down
```
