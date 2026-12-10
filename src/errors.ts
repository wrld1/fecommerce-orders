import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

export class DomainError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export class NotFoundError extends Error {}

export class ConflictError extends Error {}

type Issue = { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] };

const firstValidationIssue = (err: HTTPException) =>
  (err.cause as { issues?: { issues: Issue[] }[] } | undefined)?.issues?.[0]
    ?.issues[0];

export function handleError(err: Error, c: Context) {
  if (err instanceof DomainError)
    return c.json({ error: err.message, field: err.field }, 422);

  if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);

  if (err instanceof ConflictError) return c.json({ error: err.message }, 409);

  if (err instanceof HTTPException && err.status !== 500) {
    const issue = err.status === 400 ? firstValidationIssue(err) : undefined;
    if (!issue) return err.getResponse();
    const first = issue.path?.[0];
    const field = typeof first === "object" ? first.key : first;
    return c.json({ error: issue.message, field: field?.toString() }, 400);
  }

  console.error(`[${c.req.method} ${c.req.path}]`, err, err.cause ?? "");
  return c.json({ error: "Internal server error." }, 500);
}
