/** An expected failure with a message that is safe to show to the user. */
export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string = "INVALID",
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export type ActionResult<T = undefined> = { ok: true; data: T; message?: string } | { ok: false; error: string };

export function errorMessage(error: unknown): string {
  if (error instanceof DomainError) return error.message;
  console.error(error);
  return "Something went wrong. Please try again.";
}
