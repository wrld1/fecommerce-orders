import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { rateLimiter, RedisStore } from "hono-rate-limiter";

import { redis } from "../redis.js";

type RedisClient = ConstructorParameters<typeof RedisStore>[0]["client"];

const client: RedisClient = {
  scriptLoad: (script) => redis.script("LOAD", script) as Promise<string>,
  evalsha: (sha, keys, args) =>
    redis.evalsha(
      sha,
      keys.length,
      ...keys,
      ...(args as (string | number)[]),
    ) as Promise<never>,
  decr: (key) => redis.decr(key),
  del: (key) => redis.del(key),
};

class FailOpenRedisStore extends RedisStore {
  override async increment(key: string) {
    try {
      return await super.increment(key);
    } catch (err) {
      console.error(
        "[rate-limit] store unavailable, allowing request:",
        (err as Error).message,
      );
      return { totalHits: 0 };
    }
  }
}

const TRUST_PROXY = process.env.TRUST_PROXY === "true";

const clientIp = (c: Context) => {
  if (TRUST_PROXY) {
    const first = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (first) return first;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
};

export const apiRateLimit = rateLimiter({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-7",
  keyGenerator: clientIp,
  store: new FailOpenRedisStore({ client, prefix: "rl:api:" }),
  message: { error: "Too many requests, please try again later." },
});
