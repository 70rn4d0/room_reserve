import "server-only";
import { redirect } from "next/navigation";
import { DomainError } from "@/lib/errors";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import type { Role } from "@/generated/prisma/client";

const RANK: Record<Role, number> = { STUDENT: 0, STAFF: 1, ADMIN: 2 };

export function hasRole(user: Pick<SessionUser, "role">, role: Role): boolean {
  return RANK[user.role] >= RANK[role];
}

/** For pages: redirects to /login when signed out, or home when the role is too low. */
export async function requirePageUser(role: Role = "STUDENT"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!hasRole(user, role)) redirect("/");
  return user;
}

/** For actions and API routes: throws a DomainError instead of redirecting. */
export async function requireUser(role: Role = "STUDENT"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new DomainError("Your session has expired. Please sign in again.", "UNAUTHORIZED");
  assertRole(user, role);
  return user;
}

export function assertRole(user: Pick<SessionUser, "role">, role: Role): void {
  if (!hasRole(user, role)) {
    throw new DomainError(role === "ADMIN" ? "Only admins can do this." : "Only Bocal staff can do this.", "FORBIDDEN");
  }
}
