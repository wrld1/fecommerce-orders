import { Redis } from "ioredis";
import "dotenv/config";

const url = process.env.REDIS_URL;
if (!url) throw new Error("REDIS_URL is not set (see .env.example)");

export const redis = new Redis(url, { maxRetriesPerRequest: 1 });

// Without a listener ioredis logs unhandled "error" events on every reconnect attempt.
redis.on("error", (err) => console.error("[redis]", err.message));
