import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { checkCampus } from "@/lib/auth/campus";
import { exchangeCode, fetchMe, STATE_COOKIE } from "@/lib/auth/ft";
import { createSession } from "@/lib/auth/session";
import { upsertFtUser } from "@/lib/auth/users";
import { env } from "@/lib/env";
import type { LoginErrorCode } from "@/lib/auth/login-errors";
import { clientIp, LIMITS, rateLimit } from "@/lib/security";

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function fail(code: LoginErrorCode) {
  const res = NextResponse.redirect(`${env.appUrl}/login?error=${code}`);
  res.cookies.delete(STATE_COOKIE);
  return res;
}

/** 42 redirects here after the user approves. Verifies state, campus, then signs in. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = request.cookies.get(STATE_COOKIE)?.value;

  if (!rateLimit(`auth:${clientIp(request.headers)}`, LIMITS.auth.limit, LIMITS.auth.windowMs).ok) {
    return fail("ratelimit");
  }
  if (url.searchParams.get("error")) return fail("cancelled");
  if (!code || !state || !expected || !sameString(state, expected)) return fail("expired");

  try {
    const me = await fetchMe(await exchangeCode(code, state));
    const campus = checkCampus(me, { campusId: env.ftCampusId, campusName: env.ftCampusName });
    if (!campus.ok) return fail(campus.code);
    const user = await upsertFtUser(me);
    await createSession(user.id);
  } catch (error) {
    console.error("42 sign-in failed", error);
    return fail("failed");
  }

  const res = NextResponse.redirect(`${env.appUrl}/`);
  res.cookies.delete(STATE_COOKIE);
  return res;
}
