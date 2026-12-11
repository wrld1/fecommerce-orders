import { Queue, type ConnectionOptions } from "bullmq";
import "dotenv/config";

function parsePositiveInt(name: string, fallback: string): number {
  const raw = process.env[name] ?? fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name}: "${raw}"`);
  }
  return value;
}

function parseRedisConnection(): ConnectionOptions {
  const urlString = process.env.REDIS_URL;
  if (!urlString) throw new Error("REDIS_URL is not set (see .env.example)");

  const parsed = new URL(urlString);
  const dbPath = parsed.pathname.replace("/", "");
  const db = dbPath ? Number(dbPath) : undefined;

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: db !== undefined && Number.isInteger(db) ? db : undefined,
    maxRetriesPerRequest: null,
  };
}

export const bullmqConnection = parseRedisConnection();

export const bullmqQueueConnection: ConnectionOptions = {
  ...bullmqConnection,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  commandTimeout: 5000,
};

export const EMAIL_QUEUE = "email-notifications";
export const REFUND_QUEUE = "order-refunds";

export const EMAIL_MAX_ATTEMPTS = parsePositiveInt("EMAIL_MAX_ATTEMPTS", "5");
export const EMAIL_BACKOFF_MS = parsePositiveInt("EMAIL_BACKOFF_MS", "1000");
export const REFUND_MAX_ATTEMPTS = parsePositiveInt("REFUND_MAX_ATTEMPTS", "3");
export const REFUND_BACKOFF_MS = parsePositiveInt("REFUND_BACKOFF_MS", "1000");

export function createEmailQueue() {
  return new Queue(EMAIL_QUEUE, {
    connection: bullmqQueueConnection,
    defaultJobOptions: {
      attempts: EMAIL_MAX_ATTEMPTS,
      backoff: { type: "exponential", delay: EMAIL_BACKOFF_MS },
      removeOnComplete: 100,
      removeOnFail: false,
    },
  });
}

export function createRefundQueue() {
  return new Queue(REFUND_QUEUE, {
    connection: bullmqQueueConnection,
    defaultJobOptions: {
      attempts: REFUND_MAX_ATTEMPTS,
      backoff: { type: "exponential", delay: REFUND_BACKOFF_MS },
      removeOnComplete: 100,
      removeOnFail: false,
    },
  });
}
