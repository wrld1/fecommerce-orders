import { serve } from "@hono/node-server";

import { app } from "./app.js";
import { db } from "./db/index.js";
import { envNumber } from "./env.js";
import { redis } from "./redis.js";

const port = envNumber("PORT", 3000, { min: 1, integer: true });

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Server is running on http://localhost:${info.port}`);
});

let stopping = false;

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[api] received ${signal}, shutting down...`);
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await Promise.allSettled([
    redis.quit().catch(() => {
      redis.disconnect();
    }),
    db.$client.end(),
  ]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
