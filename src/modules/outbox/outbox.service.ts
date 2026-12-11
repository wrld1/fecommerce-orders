import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { db, type Tx } from "../../db/index.js";
import { outboxEvents } from "../../db/schema.js";
import type { OutboxEventInput, OutboxPublisher } from "./types/outbox.types.js";

export async function enqueueOutboxEvent(tx: Tx, input: OutboxEventInput) {
  await tx
    .insert(outboxEvents)
    .values({
      eventType: input.eventType,
      aggregateId: input.aggregateId,
      dedupeKey: input.dedupeKey,
      payload: input.payload,
    })
    .onConflictDoNothing({ target: outboxEvents.dedupeKey });
}

export async function relayOutboxBatch(
  publish: OutboxPublisher,
  batchSize = 50,
  maxAttempts = 10,
): Promise<number> {
  return db.transaction(async (tx) => {
    const events = await tx
      .select()
      .from(outboxEvents)
      .where(
        and(isNull(outboxEvents.publishedAt), isNull(outboxEvents.failedAt)),
      )
      .orderBy(asc(outboxEvents.createdAt))
      .limit(batchSize)
      .for("update", { skipLocked: true });

    if (events.length === 0) return 0;

    let published = 0;
    for (const event of events) {
      try {
        await publish(event);
        await tx
          .update(outboxEvents)
          .set({ publishedAt: sql`now()`, lastError: null })
          .where(eq(outboxEvents.id, event.id));
        published += 1;
      } catch (err) {
        const nextAttempts = event.attempts + 1;
        const errorMessage = err instanceof Error ? err.message : String(err);
        await tx
          .update(outboxEvents)
          .set({
            attempts: nextAttempts,
            lastError: errorMessage,
            failedAt: nextAttempts >= maxAttempts ? sql`now()` : null,
          })
          .where(eq(outboxEvents.id, event.id));
        console.error(
          `[outbox] failed to publish ${event.eventType} (${event.id}, attempt ${nextAttempts}/${maxAttempts}):`,
          err,
        );
      }
    }

    return published;
  });
}

export async function relayAllOutboxEvents(
  publish: OutboxPublisher,
  batchSize = 50,
  maxAttempts = 10,
): Promise<number> {
  let total = 0;
  while (true) {
    const count = await relayOutboxBatch(publish, batchSize, maxAttempts);
    total += count;
    if (count < batchSize) return total;
  }
}
