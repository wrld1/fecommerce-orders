import { z } from "zod";

import {
  emailNotificationStatusEnum,
  emailNotificationTypeEnum,
} from "../../../db/schema.js";

export const emailIdParam = z.object({
  id: z.uuid("Invalid notification id."),
});

export const listEmailsQuery = z.object({
  orderId: z.uuid().optional(),
  status: z.enum(emailNotificationStatusEnum.enumValues).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const emailNotificationDto = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  type: z.enum(emailNotificationTypeEnum.enumValues),
  recipientEmail: z.email(),
  subject: z.string(),
  body: z.string(),
  status: z.enum(emailNotificationStatusEnum.enumValues),
  attempts: z.int().nonnegative(),
  lastError: z.string().nullable(),
  sentAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
