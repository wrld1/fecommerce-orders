# fecommerce-orders

Orders API: Hono + Drizzle ORM + PostgreSQL.

## Setup

Requires Node 22+ and Docker.

```sh
npm install
cp .env.example .env
npm run services:up  # start Postgres and Redis (docker compose)
npm run db:migrate   # apply migrations in ./drizzle
npm run db:seed      # load customers, coupons and products from src/db/seed-data.ts
npm run dev          # http://localhost:3000
npm run worker       # background worker (order expiry, outbox relay, BullMQ email & refund queues)
```

## Database scripts

| Script | What it does |
|---|---|
| `db:generate` | Create a new migration from changes in `src/db/schema.ts` |
| `db:migrate` | Apply pending migrations |
| `db:seed` | Upsert seed data (safe to re-run) |
| `db:studio` | Browse the database in Drizzle Studio |
