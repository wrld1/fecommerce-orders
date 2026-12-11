import { Worker } from "bullmq";
import "dotenv/config";

import { db } from "./db/index.js";
import { deliverOrderConfirmationEmail } from "./modules/notifications/index.js";
import {
  completeRefund,
  expireAllOverdueOrders,
  failRefund,
} from "./modules/orders/index.js";
import { relayAllOutboxEvents } from "./modules/outbox/index.js";
import {
  bullmqConnection,
  createEmailQueue,
  createRefundQueue,
  EMAIL_MAX_ATTEMPTS,
  EMAIL_QUEUE,
  REFUND_MAX_ATTEMPTS,
  REFUND_QUEUE,
} from "./queue.js";

function parsePositiveNumber(name: string, fallback: string): number {
  const raw = process.env[name] ?? fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid ${name}: "${raw}"`);
  }
  return value;
}

function parseNonNegativeNumber(name: string, fallback: string): number {
  const raw = process.env[name] ?? fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid ${name}: "${raw}"`);
  }
  return value;
}

const EXPIRY_POLL_MS = parsePositiveNumber("ORDER_EXPIRY_POLL_MS", "10000");
const OUTBOX_POLL_MS = parsePositiveNumber("OUTBOX_POLL_MS", "1000");
const REFUND_PROCESSING_DELAY_MS = parseNonNegativeNumber(
  "REFUND_PROCESSING_DELAY_MS",
  "1500",
);
const REFUND_FAIL_RATE = parseNonNegativeNumber("REFUND_FAIL_RATE", "0");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const emailQueue = createEmailQueue();
const refundQueue = createRefundQueue();

const emailWorker = new Worker<{ orderId: string }>(
  EMAIL_QUEUE,
  async (job) => {
    const attemptNumber = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? EMAIL_MAX_ATTEMPTS;
    await deliverOrderConfirmationEmail(job.data.orderId, {
      attemptNumber,
      maxAttempts,
    });
  },
  { connection: bullmqConnection, concurrency: 5 },
);

emailWorker.on("failed", (job, err) => {
  const attempt = job ? job.attemptsMade : 0;
  const maxAttempts = job?.opts.attempts ?? EMAIL_MAX_ATTEMPTS;
  const status = attempt >= maxAttempts ? "dead-lettered" : "will retry";
  console.error(
    `[email-worker] job ${job?.id ?? "unknown"} failed (${attempt}/${maxAttempts}, ${status}):`,
    err.message,
  );
});

const refundWorker = new Worker<{ orderId: string }>(
  REFUND_QUEUE,
  async (job) => {
    const attemptNumber = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? REFUND_MAX_ATTEMPTS;

    try {
      if (REFUND_PROCESSING_DELAY_MS > 0) {
        await sleep(REFUND_PROCESSING_DELAY_MS);
      }

      if (REFUND_FAIL_RATE > 0 && Math.random() < REFUND_FAIL_RATE) {
        throw new Error("Simulated refund provider temporary failure.");
      }

      const completed = await completeRefund(job.data.orderId);
      if (completed) {
        console.log(`[refund-worker] refunded order ${job.data.orderId}`);
      }
    } catch (err) {
      if (attemptNumber >= maxAttempts) {
        await failRefund(job.data.orderId).catch((failErr) => {
          console.error(
            `[refund-worker] failed to mark order ${job.data.orderId} as refund_failed:`,
            failErr,
          );
        });
      }
      throw err;
    }
  },
  { connection: bullmqConnection, concurrency: 5 },
);

refundWorker.on("failed", (job, err) => {
  const attempt = job ? job.attemptsMade : 0;
  const maxAttempts = job?.opts.attempts ?? REFUND_MAX_ATTEMPTS;
  const status = attempt >= maxAttempts ? "marked refund_failed" : "will retry";
  console.error(
    `[refund-worker] job ${job?.id ?? "unknown"} failed (${attempt}/${maxAttempts}, ${status}):`,
    err.message,
  );
});

async function publishOutboxEvent(event: {
  eventType: "order_confirmation_email" | "order_refund_requested";
  dedupeKey: string;
  payload: Record<string, unknown>;
}) {
  const jobId = event.dedupeKey.replaceAll(":", "_");
  if (event.eventType === "order_confirmation_email") {
    await emailQueue.add("send-order-confirmation", event.payload, { jobId });
    return;
  }
  await refundQueue.add("process-order-refund", event.payload, { jobId });
}

let stopping = false;
let expiryTimer: NodeJS.Timeout | undefined;
let outboxTimer: NodeJS.Timeout | undefined;
let expiryInflight: Promise<void> | null = null;
let outboxInflight: Promise<void> | null = null;

async function runExpiryTick() {
  try {
    const expired = await expireAllOverdueOrders();
    if (expired > 0) {
      console.log(`[expiry-worker] expired ${expired} order(s)`);
    }
  } catch (err) {
    console.error("[expiry-worker] sweep failed:", err);
  }
}

async function runOutboxTick() {
  try {
    await relayAllOutboxEvents(publishOutboxEvent);
  } catch (err) {
    console.error("[outbox-relay] relay failed:", err);
  }
}

function scheduleExpiry() {
  if (stopping) return;
  expiryTimer = setTimeout(() => {
    expiryInflight = runExpiryTick().finally(() => {
      expiryInflight = null;
      scheduleExpiry();
    });
  }, EXPIRY_POLL_MS);
}

function scheduleOutbox() {
  if (stopping) return;
  outboxTimer = setTimeout(() => {
    outboxInflight = runOutboxTick().finally(() => {
      outboxInflight = null;
      scheduleOutbox();
    });
  }, OUTBOX_POLL_MS);
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] received ${signal}, shutting down...`);
  if (expiryTimer) clearTimeout(expiryTimer);
  if (outboxTimer) clearTimeout(outboxTimer);
  await Promise.all([
    expiryInflight,
    outboxInflight,
    emailWorker.close(),
    refundWorker.close(),
  ]);
  await Promise.all([emailQueue.close(), refundQueue.close()]);
  await db.$client.end();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.log(
  `[worker] started (expiry poll ${EXPIRY_POLL_MS}ms, outbox poll ${OUTBOX_POLL_MS}ms)`,
);
expiryInflight = runExpiryTick().finally(() => {
  expiryInflight = null;
  scheduleExpiry();
});
outboxInflight = runOutboxTick().finally(() => {
  outboxInflight = null;
  scheduleOutbox();
});
