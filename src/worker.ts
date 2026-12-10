import "dotenv/config";

import { db } from "./db/index.js";
import { expireAllOverdueOrders } from "./modules/orders/index.js";

const rawPollMs = process.env.ORDER_EXPIRY_POLL_MS ?? "10000";
const POLL_MS = Number(rawPollMs);
if (!Number.isFinite(POLL_MS) || POLL_MS <= 0) {
  throw new Error(`Invalid ORDER_EXPIRY_POLL_MS: "${rawPollMs}"`);
}

let stopping = false;
let timer: NodeJS.Timeout | undefined;
let inflight: Promise<void> | null = null;

async function runTick() {
  try {
    const expired = await expireAllOverdueOrders();
    if (expired > 0) {
      console.log(`[expiry-worker] expired ${expired} order(s)`);
    }
  } catch (err) {
    console.error("[expiry-worker] sweep failed:", err);
  }
}

function scheduleNext() {
  if (stopping) return;
  timer = setTimeout(() => {
    inflight = runTick().finally(() => {
      inflight = null;
      scheduleNext();
    });
  }, POLL_MS);
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[expiry-worker] received ${signal}, shutting down...`);
  if (timer) clearTimeout(timer);
  if (inflight) await inflight;
  await db.$client.end();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.log(`[expiry-worker] started (poll interval ${POLL_MS}ms)`);
inflight = runTick().finally(() => {
  inflight = null;
  scheduleNext();
});
