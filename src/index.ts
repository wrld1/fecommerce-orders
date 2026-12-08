import { serve } from "@hono/node-server";
import { sql } from "drizzle-orm";
import { Hono } from "hono";

import { db } from "./db/index.js";
import { redis } from "./redis.js";

const app = new Hono();

app.get("/", (c) => {
  return c.text("Hello Hono!");
});

// Readiness check for load balancers / orchestrators: 503 if a dependency is unreachable.
app.get("/health", async (c) => {
  const [postgres, cache] = await Promise.allSettled([
    db.execute(sql`select 1`),
    redis.ping(),
  ]);
  const status = {
    postgres: postgres.status === "fulfilled" ? "up" : "down",
    redis: cache.status === "fulfilled" ? "up" : "down",
  };
  const healthy = Object.values(status).every((s) => s === "up");
  return c.json({ status: healthy ? "ok" : "degraded", ...status }, healthy ? 200 : 503);
});

serve(
  {
    fetch: app.fetch,
    port: 3000,
  },
  (info) => {
    console.log(`Server is running on http://localhost:${info.port}`);
  },
);
