import { randomUUID } from "node:crypto";
import { and, desc, eq, or, sql } from "drizzle-orm";

import { db } from "../../db/index.js";
import { emailNotifications, type EmailNotification } from "../../db/schema.js";
import { ConflictError, NotFoundError } from "../../errors.js";
import { getOrder } from "../orders/index.js";
import { enqueueOutboxEvent } from "../outbox/index.js";
import type {
  DeliverEmailOptions,
  EmailDeliveryResult,
  EmailMessage,
} from "./types/notifications.types.js";

function formatMinor(minor: number, currency: "GBP" | "EUR"): string {
  const symbol = currency === "GBP" ? "£" : "€";
  return `${symbol}${(minor / 100).toFixed(2)}`;
}

type ConfirmationOrder = NonNullable<Awaited<ReturnType<typeof getOrder>>>;

export function formatOrderConfirmationEmail(
  order: ConfirmationOrder,
): EmailMessage {
  const linesText = order.lines
    .map(
      (line) =>
        `- ${line.quantity} × ${line.productName} (${formatMinor(line.unitPriceMinor, order.currency)} each): ${formatMinor(line.totalMinor, order.currency)}`,
    )
    .join("\n");

  const discountLine =
    order.discountMinor > 0
      ? `Discount${order.couponCode ? ` (${order.couponCode})` : ""}: -${formatMinor(order.discountMinor, order.currency)}\n`
      : "";

  const vatPercent = (order.vatRateBps / 100).toFixed(0);
  const body = [
    `Hello ${order.customer.name},`,
    "",
    `Thank you for your order #${order.id}.`,
    "",
    "Items:",
    linesText,
    "",
    `Subtotal (ex. VAT): ${formatMinor(order.subtotalMinor, order.currency)}`,
    `${discountLine}VAT (${vatPercent}%): ${formatMinor(order.vatMinor, order.currency)}`,
    `Total paid: ${formatMinor(order.totalMinor, order.currency)} ${order.currency}`,
  ].join("\n");

  return {
    to: order.customer.email,
    subject: `Order confirmation #${order.id}`,
    body,
  };
}

async function simulatedEmailSender(message: EmailMessage): Promise<void> {
  const failRate = Number(process.env.EMAIL_FAIL_RATE ?? "0");
  if (Number.isFinite(failRate) && failRate > 0 && Math.random() < failRate) {
    throw new Error("Simulated email provider temporary failure.");
  }
  console.log(`[email-worker] sent "${message.subject}" to ${message.to}`);
}

export async function deliverOrderConfirmationEmail(
  orderId: string,
  options: DeliverEmailOptions,
): Promise<EmailDeliveryResult> {
  const order = await getOrder(orderId);
  if (!order) return "skipped";

  const message = formatOrderConfirmationEmail(order);

  await db
    .insert(emailNotifications)
    .values({
      orderId,
      type: "order_confirmation",
      recipientEmail: message.to,
      subject: message.subject,
      body: message.body,
    })
    .onConflictDoNothing({
      target: [emailNotifications.orderId, emailNotifications.type],
    });

  const [claimed] = await db
    .update(emailNotifications)
    .set({ status: "sending", updatedAt: new Date() })
    .where(
      and(
        eq(emailNotifications.orderId, orderId),
        eq(emailNotifications.type, "order_confirmation"),
        or(
          eq(emailNotifications.status, "pending"),
          and(
            eq(emailNotifications.status, "sending"),
            sql`${emailNotifications.updatedAt} < now() - interval '30 seconds'`,
          ),
        ),
      ),
    )
    .returning({ id: emailNotifications.id });

  if (!claimed) return "skipped";

  try {
    await (options.sender ?? simulatedEmailSender)(message);
    await db
      .update(emailNotifications)
      .set({
        status: "sent",
        attempts: options.attemptNumber,
        lastError: null,
        sentAt: new Date(),
      })
      .where(eq(emailNotifications.id, claimed.id));
    return "sent";
  } catch (err) {
    const isFinal = options.attemptNumber >= options.maxAttempts;
    const errorMessage = err instanceof Error ? err.message : String(err);
    await db
      .update(emailNotifications)
      .set({
        status: isFinal ? "dead_letter" : "pending",
        attempts: options.attemptNumber,
        lastError: errorMessage,
      })
      .where(eq(emailNotifications.id, claimed.id));
    throw err;
  }
}

export async function listEmailNotifications(filter: {
  orderId?: string;
  status?: EmailNotification["status"];
  limit: number;
}) {
  const conditions = [];
  if (filter.orderId) conditions.push(eq(emailNotifications.orderId, filter.orderId));
  if (filter.status) conditions.push(eq(emailNotifications.status, filter.status));

  return db
    .select()
    .from(emailNotifications)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(emailNotifications.createdAt))
    .limit(filter.limit);
}

export async function retryDeadLetterEmail(id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(emailNotifications)
      .where(eq(emailNotifications.id, id))
      .for("update");

    if (!row) throw new NotFoundError("Email notification not found.");
    if (row.status !== "dead_letter") {
      throw new ConflictError(
        "Only dead-letter email notifications can be retried.",
      );
    }

    const [updated] = await tx
      .update(emailNotifications)
      .set({ status: "pending", lastError: null })
      .where(eq(emailNotifications.id, id))
      .returning();

    await enqueueOutboxEvent(tx, {
      eventType: "order_confirmation_email",
      aggregateId: row.orderId,
      dedupeKey: `order-confirmation-retry:${row.id}:${randomUUID()}`,
      payload: { orderId: row.orderId },
    });

    return updated;
  });
}
