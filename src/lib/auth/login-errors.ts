// Sign-in errors travel in the URL as short codes, never as free text, so a
// crafted link cannot make the login page display an attacker's message.

export const LOGIN_ERRORS = {
  campus: "This platform is only for 1337 Benguerir students and staff.",
  inactive: "Your 42 account is not active.",
  nocampus: "We could not find your primary campus on your 42 profile.",
  expired: "Sign-in expired. Please try again.",
  cancelled: "42 sign-in was cancelled.",
  ratelimit: "Too many sign-in attempts. Please wait a few minutes.",
  config: "42 sign-in is not configured yet (FT_CLIENT_ID / FT_CLIENT_SECRET).",
  failed: "42 sign-in failed. Please try again.",
  devinput: "Dev sign-in: use 2–20 letters, digits or dashes.",
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERRORS;

export function loginErrorMessage(code: unknown): string | null {
  // Own keys only: `"__proto__" in obj` is true for every object.
  return typeof code === "string" && Object.hasOwn(LOGIN_ERRORS, code) ? LOGIN_ERRORS[code as LoginErrorCode] : null;
}
