import { Hono } from "hono";
import { defineHandler } from "hono/handler";
import { z } from "zod";

import {
  emailIdParam,
  emailNotificationDto,
  listEmailsQuery,
} from "./dto/notifications.dto.js";
import {
  listEmailNotifications,
  retryDeadLetterEmail,
} from "./notifications.service.js";

export const notificationsRoutes = new Hono()
  .get(
    "/emails",
    defineHandler({
      query: listEmailsQuery,
      response: z.array(emailNotificationDto),
    })((c, { query }) => listEmailNotifications(query)),
  )
  .post(
    "/emails/:id/retry",
    defineHandler({
      param: emailIdParam,
      response: emailNotificationDto,
    })((c, { param }) => retryDeadLetterEmail(param.id)),
  );
