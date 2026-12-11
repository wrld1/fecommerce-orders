import { sql } from "drizzle-orm";
import { Hono } from "hono";

import { db } from "./db/index.js";
import { handleError } from "./errors.js";
import { apiRateLimit } from "./middleware/rate-limit.js";
import { customersRoutes } from "./modules/customers/index.js";
import { notificationsRoutes } from "./modules/notifications/index.js";
import { ordersRoutes } from "./modules/orders/index.js";
import { productsRoutes } from "./modules/products/index.js";
import { redis } from "./redis.js";

export const app = new Hono();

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
  return c.json(
    { status: healthy ? "ok" : "degraded", ...status },
    healthy ? 200 : 503,
  );
});

app.use("*", apiRateLimit);

app.route("/api/products", productsRoutes);
app.route("/api/customers", customersRoutes);
app.route("/api/orders", ordersRoutes);
app.route("/api/notifications", notificationsRoutes);

app.notFound((c) => c.json({ error: "Not found." }, 404));
app.onError(handleError);
