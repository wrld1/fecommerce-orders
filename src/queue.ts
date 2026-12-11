import { Queue, type ConnectionOptions } from "bullmq";
import "dotenv/config";

import { envNumber } from "./env.js";
import type { OutboxEvent } from "./db/schema.js";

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

export const EMAIL_MAX_ATTEMPTS = envNumber("EMAIL_MAX_ATTEMPTS", 5, {
  min: 1,
  integer: true,
});
export const EMAIL_BACKOFF_MS = envNumber("EMAIL_BACKOFF_MS", 1000, {
  min: 1,
  integer: true,
});
export const REFUND_MAX_ATTEMPTS = envNumber("REFUND_MAX_ATTEMPTS", 3, {
  min: 1,
  integer: true,
});
export const REFUND_BACKOFF_MS = envNumber("REFUND_BACKOFF_MS", 1000, {
  min: 1,
  integer: true,
});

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

export const toBullMqJobId = (dedupeKey: string) =>
  dedupeKey.replaceAll(":", "_");

export function createOutboxPublisher(
  emailQueue: Pick<Queue, "add">,
  refundQueue: Pick<Queue, "add">,
) {
  return async (
    event: Pick<OutboxEvent, "eventType" | "dedupeKey" | "payload">,
  ) => {
    const jobId = toBullMqJobId(event.dedupeKey);
    if (event.eventType === "order_confirmation_email") {
      await emailQueue.add("send-order-confirmation", event.payload, { jobId });
      return;
    }
    await refundQueue.add("process-order-refund", event.payload, { jobId });
  };
}
