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

/** The requested resource doesn't exist (404). Thrown, because handlers with a response schema can't return c.json(). */
export class NotFoundError extends Error {}

type Issue = { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] };

// defineHandler() puts the raw Standard Schema issues per target in the exception's cause.
const firstValidationIssue = (err: HTTPException) =>
  (err.cause as { issues?: { issues: Issue[] }[] } | undefined)?.issues?.[0]
    ?.issues[0];

/** Every error response is `{ error, field? }`, so the frontend handles all of them one way. */
export function handleError(err: Error, c: Context) {
  if (err instanceof DomainError)
    return c.json({ error: err.message, field: err.field }, 422);

  if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);

  // 400 = the request failed its schema. A 500 HTTPException is a response that failed its schema: our bug, logged below.
  if (err instanceof HTTPException && err.status !== 500) {
    const issue = err.status === 400 ? firstValidationIssue(err) : undefined;
    if (!issue) return err.getResponse();
    const first = issue.path?.[0];
    const field = typeof first === "object" ? first.key : first;
    return c.json({ error: issue.message, field: field?.toString() }, 400);
  }

  // Log the details, never send them: DB errors can leak schema and query text.
  console.error(`[${c.req.method} ${c.req.path}]`, err, err.cause ?? "");
  return c.json({ error: "Internal server error." }, 500);
}
