# Orders Module — Architecture, Decisions & Production Readiness

Companion documentation for [`fecommerce-orders`](https://github.com/wrld1/fecommerce-orders) and [`fecommerce`](https://github.com/wrld1/fecommerce).

---

## 1. High-Level Production Architecture

```mermaid
flowchart TB
  Browser["Customer Browser<br/>(React SPA on CDN)"] --> LB["Load Balancer / Reverse Proxy<br/>(TLS, X-Forwarded-For)"]
  LB --> API["Stateless API Instances (2+)<br/>(Hono + Zod + Rate Limiter)"]

  API -->|"Transactional writes & row locks"| PgPool["PgBouncer / RDS Proxy"]
  PgPool --> PG[("PostgreSQL Primary<br/>orders, order_lines, payment_attempts,<br/>outbox_events, email_notifications")]

  API -->|"Rate-limit counters"| Redis[("Redis HA<br/>Rate Limits + BullMQ Queues / DLQ")]

  Workers["Separate Worker Instances (2+)<br/>(Expiry Sweeper, Outbox Relay,<br/>Email & Refund Consumers)"] -->|"FOR UPDATE SKIP LOCKED"| PgPool
  Workers -->|"Enqueue & consume jobs<br/>(exponential backoff)"| Redis

  Workers -->|"Send confirmation email"| EmailProvider["Email Provider<br/>(SES / Postmark — Simulated Locally)"]
  Workers -->|"Process refund / session cancel"| PSP["Payment Provider (PSP)<br/>(Simulated Locally)"]
  PSP -->|"Async Payment / Refund Webhooks"| LB
```

### Component Responsibilities

| Component | Responsibility |
|---|---|
| **React SPA (`fecommerce`)** | Product catalog, cart, checkout quote preview, payment/refund triggers, order & email status polling. |
| **Load Balancer** | TLS termination, health checks (`/health`), routing across stateless API instances, forwarding client IP (`X-Forwarded-For`). |
| **API Instances (`src/index.ts`, `src/app.ts`)** | Input validation (Zod), proxy-aware rate limiting, pure pricing/state checks, atomic Postgres transactions (orders, payments, refund requests, outbox inserts). |
| **Worker Instances (`src/worker.ts`)** | Independent background process running: (1) `SKIP LOCKED` expiry sweeper, (2) transactional outbox relay to BullMQ, (3) BullMQ email worker, and (4) BullMQ refund worker. |
| **PostgreSQL** | Single source of truth for inventory, orders, payment attempts, idempotency constraints, outbox events, and email delivery records. |
| **Redis** | Distributed rate-limit counters (fail-open) and BullMQ job storage, retry scheduling, and failed/dead-letter sets. |

### Implemented vs. Simulated vs. Production-Only

| Capability | Status | Details |
|---|---|---|
| Order creation, pricing, VAT, coupons, stock locking | **Implemented** | Server-side minor-unit calculations, `SELECT ... FOR UPDATE` stock reservation. |
| Payment attempts, idempotency, DB-clock expiry guard | **Implemented** | `payment_attempts` table, `Idempotency-Key` replay, `WHERE payment_status = 'pending' AND expires_at > now()`. |
| 10-minute automatic expiry sweeper | **Implemented** | Standalone worker polling with `FOR UPDATE SKIP LOCKED` and partial index `orders_pending_expires_at`. |
| Transactional Outbox + BullMQ relay & workers | **Implemented** | Atomic outbox inserts, fast-fail producer connection, poison-pill `failedAt` cap, exponential backoff. |
| Email notification tracking & dead-letter retry API/UI | **Implemented** | Atomic `"sending"` claim, `GET /api/notifications/emails`, `POST /api/notifications/emails/:id/retry`. |
| Payment gateway & refund settlement | **Simulated** | Outcome toggle (`succeeded` / `failed`) on `/payments`; configurable delay & failure rate (`REFUND_PROCESSING_DELAY_MS`, `REFUND_FAIL_RATE`). |
| Email delivery | **Simulated** | Formatted receipts persisted to `email_notifications` and logged; configurable failures via `EMAIL_FAIL_RATE`. |
| Auth, LB/CDN, PgBouncer, Redis HA, real PSP webhooks | **Production-Only** | Documented below in [Production Readiness](#4-production-readiness). |

---

## 2. Technical Decisions & Assumptions

### Technology Choices
* **Node.js + TypeScript + Hono + Zod:** Lightweight, fast HTTP layer with end-to-end schema validation (`defineHandler`) and uniform `{ error, field? }` error mapping via custom `DomainError` (`422`), `ConflictError` (`409`), and `NotFoundError` (`404`).
* **PostgreSQL + Drizzle ORM:** Strict ACID transactions, row locks (`FOR UPDATE`, `FOR UPDATE SKIP LOCKED`), partial indexes (`orders_pending_expires_at`, `outbox_events_unpublished_created`), and DB `now()` as the single clock.
* **Redis + BullMQ:** Reuses Redis for both distributed rate limiting and durable job queues with built-in exponential backoff, concurrency control, and failed-job inspection (via RedisInsight).
* **React + TanStack Query + React Hook Form + shadcn/ui:** Responsive UI with server-driven quotes (debounced email input), automatic polling for in-flight orders/emails, and client-persisted idempotency keys across retries.

### Key Architectural Decisions
1. **DB Sweeper (`FOR UPDATE SKIP LOCKED`) for 10-minute expiry:**
   * Postgres is the sole source of truth, avoiding dual-write risks where a delayed queue job could be lost and leave stock locked forever.
   * Multiple worker instances safely claim non-overlapping batches using the partial index on `expires_at WHERE payment_status = 'pending'`.
   * Even before the sweeper ticks, `payOrder` blocks overdue orders using Postgres `now()`.
2. **Transactional Outbox + BullMQ for confirmation emails and refunds:**
   * `payOrder` and `requestRefund` insert into `outbox_events` in the **same Postgres transaction** as the order update, guaranteeing no lost notifications or refunds if Redis is momentarily unavailable.
   * The outbox relay uses a fast-fail Redis connection (`enableOfflineQueue: false`, `maxRetriesPerRequest: 1`) so a Redis outage never hangs open Postgres transactions, and caps `attempts` with `failedAt` so broken rows never starve newer events.
   * Email delivery uses an atomic conditional claim (`pending → sending` with a 30s stale-lock reclaim) so overlapping deliveries never double-send, and email failures never roll back payment/order status.
3. **Pure domain modules (`orders.pricing.ts`, `orders.state.ts`):**
   * All pricing math (integer minor units) and state transitions live in pure functions with zero HTTP or DB dependencies, making them easy to reason about and unit test.
4. **End-to-end idempotency:**
   * The frontend generates and retains `Idempotency-Key` across network/error retries; Postgres enforces `UNIQUE(order_id, idempotency_key)` on `payment_attempts` and tracks `refund_idempotency_key` on `orders` (while rotating the outbox `dedupeKey` on retries after `refund_failed`).

### Business Assumptions
* **VAT & Currency:** Standard VAT rates are **GB 20%** and **IE 23%** (configured in `VAT_RATES_BPS`). Currency follows `customer.orderCurrency` (`GBP`/`EUR`) and VAT follows `customer.deliveryCountry` (`GB`/`IE`), even if they differ. Products without a price in the customer's currency cannot be added to cart or ordered.
* **Pricing & Rounding:** Calculated per line in integer minor units: `net = unitPrice * qty`, discount applied to net **before VAT**, `vat = round(taxable * rate)` using round-half-up (`Math.round` on non-negative integers), then summed. Duplicate product IDs in one order request are merged; max `99` units per line.
* **Coupons:** Maximum one coupon per order, owned by the customer, with `expired = false`. Category coupons apply only to matching lines and reject the order if no line matches.
* **Stock & Counters:** Stock is reserved atomically at order creation (`inStock >= qty` unless `allowSellingWhenOutOfStock = true`) and released on expiry or refund. `completedOrdersCount` increments on payment success and decrements on refund; `abandonedOrdersCount` increments on expiry.
* **Payments & Refunds:** Failed payment attempts are recorded and leave the order `pending` for retry until `expiresAt`. Refunds are full-only, have no time limit, restock items, and can be retried if `refund_failed`.

### Known Limitations
* **No authentication:** Per brief scope, customers switch accounts in the header and look up orders by email (rate-limited, but not authenticated).
* **In-memory cart:** Cart state lives in React memory for this demo and resets on full page reload.
* **Reusable coupons:** Seeded coupons do not enforce single-use (`usedByOrderId` was deferred).
* **Postgres `pgEnum`:** Changing or removing enum values in production requires type migration; `TEXT + CHECK` constraints or lookup tables are easier to evolve long-term.

---

## 3. Automated Tests

Tests prioritize high-risk domain rules, concurrency races, failure isolation, and the HTTP boundary (**30 tests across 8 suites**):

| Suite | File | What & Why |
|---|---|---|
| Pricing | [`orders.pricing.test.ts`](src/modules/orders/tests/orders.pricing.test.ts) | Currency/VAT rates, discount-before-VAT half-up rounding, category/expired/unknown coupons, stock rules, line merging. |
| State machine | [`orders.state.test.ts`](src/modules/orders/tests/orders.state.test.ts) | Valid lifecycle transitions and `ConflictError` (`409`) guards on illegal transitions. |
| Payments & expiry | [`orders.payments.test.ts`](src/modules/orders/tests/orders.payments.test.ts) | Failed-payment retries, idempotency replay/mismatch, DB-clock expiry guard, concurrent double-pay race, `SKIP LOCKED` concurrent expiry & restock. |
| Refunds | [`orders.refunds.test.ts`](src/modules/orders/tests/orders.refunds.test.ts) | Invalid-state rejections, idempotent refund + outbox enqueue, restock + counter decrement, `refund_failed` retry with same idempotency key. |
| Notifications & outbox | [`notifications.test.ts`](src/modules/notifications/tests/notifications.test.ts) | Receipt formatting (including fractional VAT), atomic email claim under concurrent workers, retry & `dead_letter` + manual retry without affecting payment status, outbox `failedAt` isolation. |
| Outbox publisher | [`outbox.publisher.test.ts`](src/modules/outbox/tests/outbox.publisher.test.ts) | BullMQ `jobId` colon sanitization and queue routing. |
| HTTP API & stock race | [`orders.api.test.ts`](src/modules/orders/tests/orders.api.test.ts) | Full HTTP lifecycle (`400`/`404`/`409`/`422`/`200`/`201`) and concurrent last-unit stock reservation (`Promise.allSettled`). |

---

## 4. Production Readiness

Before deploying to real production:
* **Authentication & Authorization:** Replace the account switcher and email-only order lookup with JWT/session auth and ownership checks (`order.customerId === authUser.id`).
* **Real PSP & Webhooks:** Integrate a real PSP with signed webhooks and an idempotent webhook inbox. Handle **late payments** (webhook arriving right after expiry) via PSP session cancellation or automated refund/reconciliation.
* **Real Email Provider:** Swap `simulatedEmailSender` for SES/Postmark/Resend with bounce/complaint webhooks.
* **Database & Queue HA:** Managed PostgreSQL with **PgBouncer / RDS Proxy**, automated PITR backups, and connection/statement timeouts on workers. Use Redis HA/Sentinel or migrate BullMQ to **SQS / RabbitMQ** (the transactional outbox makes the transport swap localized to `worker.ts`).
* **Observability & Operations:** Structured JSON logs with correlation/order IDs, worker liveness probes, metrics and alerts on **expiry lag** (`now() - oldest overdue expires_at`), **outbox backlog / `failed_at` count**, and **DLQ depth**.
* **Security, CI/CD & Compliance:** CI pipeline running typecheck/lint/tests on PRs, automated expand-contract DB migrations, secret manager (AWS Secrets Manager / Vault), HTTPS/CORS tightening, and GDPR PII retention/redaction in logs and notifications.

---

## 5. AI-Assisted Development

AI tools were used as an engineering pair throughout the lifecycle while keeping human ownership over architecture, data integrity, and verification:

* **Requirements & Planning:** Analysed the intentionally incomplete PDF brief to surface open questions (currency/country mismatch, reserve-on-create vs. pay, discount-before-VAT rounding, expiry race conditions) and structured [docs/requirements.md](../docs/requirements.md) before writing code.
* **Technical Research & Trade-offs:** Evaluated expiry mechanisms (in-memory timers vs. BullMQ delayed jobs vs. `FOR UPDATE SKIP LOCKED` DB sweeper), queue brokers (BullMQ vs. RabbitMQ), and Postgres schema trade-offs (`pgEnum` vs. `TEXT + CHECK`, partial indexes).
* **Implementation & Testing:** Built the payment attempts flow, expiry worker, transactional outbox + BullMQ consumers, frontend checkout/order UI, and concurrency integration tests.
* **Review & Bug Fixing:** Used structured codebase audits (`/ponytail-audit`) to catch subtle production bugs (refund retry `dedupeKey` reuse, Redis offline-queue hanging inside Postgres transactions, proxy IP rate-limit sharing, concurrent email double-sends, and BullMQ `:` `jobId` validation).

### Representative Prompt Excerpts
1. *Requirements & Architecture:* `"What will a worker be for expiration? How will it get pending orders? Explain what is better for reliability and scale: BullMQ delayed jobs vs. a Postgres FOR UPDATE SKIP LOCKED sweeper."`
2. *Queue & Outbox Design:* `"I want to use BullMQ with a transactional outbox for confirmation emails and refunds, plus see how RabbitMQ would compare for production."`
3. *Client vs. Server Correctness:* `"Is it good practice to generate the idempotency key on the frontend instead of the backend? Won't a default parameter regenerate it on retry?"`
4. *Audit & Hardening:* `"/ponytail-audit — review the whole repo for bugs, concurrency races, security holes, dead code, and missing tests."`
