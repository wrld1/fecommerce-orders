import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

/** A business-rule failure the client can fix (422); `field` names the request field to highlight. */
export class DomainError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

type Issue = { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] };

// defineHandler() puts the raw Standard Schema issues per target in the exception's cause.
const firstValidationIssue = (err: HTTPException) =>
  (err.cause as { issues?: { issues: Issue[] }[] } | undefined)?.issues?.[0]
    ?.issues[0];

/** Every error response is `{ error, field? }`, so the frontend handles all of them one way. */
export function handleError(err: Error, c: Context) {
  if (err instanceof DomainError)
    return c.json({ error: err.message, field: err.field }, 422);

  if (err instanceof HTTPException) {
    const issue = firstValidationIssue(err);
    if (!issue) return err.getResponse();
    const first = issue.path?.[0];
    const field = typeof first === "object" ? first.key : first;
    return c.json({ error: issue.message, field: field?.toString() }, 400);
  }

  // Log the details, never send them: DB errors can leak schema and query text.
  console.error(`[${c.req.method} ${c.req.path}]`, err);
  return c.json({ error: "Internal server error." }, 500);
}
