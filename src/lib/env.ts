import "server-only";
import { parseLoginList } from "@/lib/auth/login-list";
import { DEFAULT_TIMEZONE } from "@/lib/time";

function loginList(name: "ADMIN_LOGINS" | "STAFF_LOGINS"): string[] {
  const { logins, invalid } = parseLoginList(process.env[name]);
  if (invalid.length) console.warn(`[room-reserve] ${name}: ignored ${invalid.map((s) => JSON.stringify(s)).join(", ")} (not a valid 42 login).`);
  return logins;
}

export const env = {
  appUrl: (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  timeZone: process.env.APP_TIMEZONE || DEFAULT_TIMEZONE,

  ftClientId: process.env.FT_CLIENT_ID ?? "",
  ftClientSecret: process.env.FT_CLIENT_SECRET ?? "",
  /** Campus allowed to sign in. Matched by id when set, otherwise by name. */
  ftCampusId: process.env.FT_CAMPUS_ID ? Number(process.env.FT_CAMPUS_ID) : null,
  ftCampusName: process.env.FT_CAMPUS_NAME || "Benguerir",

  /** Several people can be listed: ADMIN_LOGINS=login1,login2,login3 */
  adminLogins: loginList("ADMIN_LOGINS"),
  staffLogins: loginList("STAFF_LOGINS"),

  /** Local-only sign-in without 42, for development and demos. Never in production. */
  devAuth: process.env.NODE_ENV !== "production" && process.env.DEV_AUTH === "true",

  isProduction: process.env.NODE_ENV === "production",
  /** Secure (+ __Host- prefixed) cookies whenever the app is served over HTTPS. */
  secureCookies: (process.env.APP_URL ?? "").startsWith("https://"),
};

// Morocco moved from UTC+1 to UTC+0 on 2026-09-20. Node builds with older tz data
// show Moroccan times one hour off, so warn loudly at startup.
const tzVersion = process.versions.tz ?? "";
if (env.timeZone === "Africa/Casablanca" && tzVersion && tzVersion < "2026") {
  console.warn(
    `[room-reserve] Node's time-zone data (${tzVersion}) predates Morocco's 2026 change to UTC+0: times will be 1 hour off. ` +
      "Update Node.js (the Docker image is already up to date).",
  );
}

export function ftConfigured(): boolean {
  return Boolean(env.ftClientId && env.ftClientSecret);
}
