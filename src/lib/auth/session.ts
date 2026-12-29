import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Role } from "@/generated/prisma/client";

// `__Host-` makes the browser refuse the cookie unless it is Secure, host-only and Path=/.
export const SESSION_COOKIE = env.secureCookies ? "__Host-rr_session" : "rr_session";
const SESSION_DAYS = 7;

export type SessionUser = {
  id: string;
  login: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
  suspendedUntil: Date | null;
};

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Removes a cookie in the browser. A plain `cookies().delete()` sends no `Secure`
 * attribute, and browsers ignore any `__Host-` cookie header without it.
 */
export function expiredCookie(name: string) {
  return { name, value: "", httpOnly: true, secure: env.secureCookies, sameSite: "lax", path: "/", expires: new Date(0) } as const;
}

/** Creates a session row and sets the cookie. Only the token's hash is stored. */
export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  // Housekeeping: drop this user's expired sessions.
  await db.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
  await db.session.create({ data: { id: hash(token), userId, expiresAt } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.secureCookies,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/** The signed-in user, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { id: hash(token) },
    include: { user: { select: { id: true, login: true, displayName: true, avatarUrl: true, role: true, suspendedUntil: true } } },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
});

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { id: hash(token) } });
  store.set(expiredCookie(SESSION_COOKIE));
}
