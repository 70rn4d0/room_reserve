import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl, STATE_COOKIE } from "@/lib/auth/ft";
import { env, ftConfigured } from "@/lib/env";
import type { LoginErrorCode } from "@/lib/auth/login-errors";
import { clientIp, LIMITS, rateLimit } from "@/lib/security";

/** Starts the 42 sign-in: remembers a random state, then sends the user to 42. */
export async function GET(request: NextRequest) {
  const rl = rateLimit(`auth-start:${clientIp(request.headers)}`, LIMITS.authStart.limit, LIMITS.authStart.windowMs);
  const fail = (code: LoginErrorCode) => NextResponse.redirect(`${env.appUrl}/login?error=${code}`);
  if (!rl.ok) return fail("ratelimit");
  if (!ftConfigured()) return fail("config");
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(state));
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: env.secureCookies,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}
