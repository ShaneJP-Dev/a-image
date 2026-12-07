/* Errors the API turns into HTTP responses. Each code maps to one status. */

export type ErrorCode =
  | "validation"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "quota_exceeded"
  | "prompt_blocked"
  | "banned"
  | "conflict";

export const HTTP_STATUS: Record<ErrorCode, number> = {
  validation: 400,
  unauthenticated: 401,
  forbidden: 403,
  banned: 403,
  not_found: 404,
  conflict: 409,
  prompt_blocked: 422,
  quota_exceeded: 429,
};

export class DomainError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
  }
}
