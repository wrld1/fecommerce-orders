import { Redis } from "ioredis";
import "dotenv/config";

const url = process.env.REDIS_URL;
if (!url) throw new Error("REDIS_URL is not set (see .env.example)");

export const redis = new Redis(url, { maxRetriesPerRequest: 1 });

redis.on("error", (err) => console.error("[redis]", err.message));
