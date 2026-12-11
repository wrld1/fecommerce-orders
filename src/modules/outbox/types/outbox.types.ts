import type { OutboxEvent } from "../../../db/schema.js";

export interface OutboxEventInput {
  eventType: OutboxEvent["eventType"];
  aggregateId: string;
  dedupeKey: string;
  payload: Record<string, unknown>;
}

export type OutboxPublisher = (event: OutboxEvent) => Promise<void>;
