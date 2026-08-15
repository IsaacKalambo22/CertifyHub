/** A business-rule failure with a stable machine-readable code. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class UnauthenticatedError extends DomainError {
  constructor() {
    super("UNAUTHENTICATED", "You must be signed in.");
  }
}

export class EmailNotVerifiedError extends DomainError {
  constructor() {
    super("EMAIL_NOT_VERIFIED", "Verify your email address first.");
  }
}

export class ForbiddenError extends DomainError {
  constructor(permission?: string) {
    super("FORBIDDEN", permission ? `Missing permission: ${permission}` : "Not allowed.");
  }
}

/** Shape every Server Action returns. */
export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; fieldErrors?: Record<string, string[]> };
