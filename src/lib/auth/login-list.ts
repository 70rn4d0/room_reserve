// Parses ADMIN_LOGINS / STAFF_LOGINS. Pure, so it can be unit-tested.

const LOGIN = /^[a-z0-9-]{2,20}$/;

/**
 * "jdoe, @salma;bocal  admin1" → ["jdoe", "salma", "bocal", "admin1"].
 * Accepts commas, semicolons or spaces between logins and an optional "@".
 * Anything that is not a valid 42 login is returned in `invalid` (never granted a role).
 */
export function parseLoginList(value: string | undefined): { logins: string[]; invalid: string[] } {
  const logins: string[] = [];
  const invalid: string[] = [];
  for (const raw of (value ?? "").split(/[\s,;]+/)) {
    const login = raw.trim().replace(/^@/, "").toLowerCase();
    if (!login) continue;
    if (!LOGIN.test(login)) invalid.push(raw);
    else if (!logins.includes(login)) logins.push(login);
  }
  return { logins, invalid };
}
