import "server-only";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { FtMe } from "@/lib/auth/campus";
import type { Role, User } from "@/generated/prisma/client";

const RANK: Record<Role, number> = { STUDENT: 0, STAFF: 1, ADMIN: 2 };

/** Role granted by ADMIN_LOGINS / STAFF_LOGINS. */
export function listedRole(login: string): Role {
  const l = login.toLowerCase();
  if (env.adminLogins.includes(l)) return "ADMIN";
  return env.staffLogins.includes(l) ? "STAFF" : "STUDENT";
}

/** True when the lists give `login` more than `role`: a demotion would be undone at the next sign-in. */
export function isListedAbove(login: string, role: Role): boolean {
  return RANK[listedRole(login)] > RANK[role];
}

/** Only 42's own image CDN is trusted for profile photos. */
export function safeAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "cdn.intra.42.fr" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Creates or refreshes the local user from a 42 profile. Never lowers a role set in
 * the app. The 42 staff flag stops counting once an admin has chosen a role by hand;
 * the login lists always win. Every role given here is written to the audit trail.
 */
export async function upsertFtUser(me: FtMe, now = new Date()): Promise<User> {
  const login = me.login.toLowerCase();
  const profile = {
    login,
    displayName: me.usual_full_name || me.displayname || login,
    email: me.email ?? null,
    avatarUrl: safeAvatarUrl(me.image?.versions?.medium ?? me.image?.link),
    lastLoginAt: now,
  };
  return db.$transaction(async (tx) => {
    // Locked, so a role change by an admin at the same moment is not overwritten.
    await tx.$queryRaw`SELECT id FROM "User" WHERE "ftId" = ${me.id} FOR UPDATE`;
    const existing = await tx.user.findUnique({ where: { ftId: me.id } });
    const before: Role = existing?.role ?? "STUDENT";

    let role = before;
    let source = "";
    const listed = listedRole(login);
    if (RANK[listed] > RANK[role]) {
      role = listed;
      source = listed === "ADMIN" ? "ADMIN_LOGINS" : "STAFF_LOGINS";
    } else if (me["staff?"] === true && role === "STUDENT") {
      const chosenByAdmin = existing && (await tx.auditEvent.findFirst({ where: { action: "ROLE_CHANGED", targetId: existing.id, actorId: { not: null } }, select: { id: true } }));
      if (!chosenByAdmin) {
        role = "STAFF";
        source = "42 staff account";
      }
    }

    const user = existing
      ? await tx.user.update({ where: { id: existing.id }, data: { ...profile, role } })
      : await tx.user.create({ data: { ftId: me.id, role, ...profile } });
    if (role !== before) {
      await recordAudit(tx, { action: "ROLE_CHANGED", targetId: user.id, detail: `${before.toLowerCase()} → ${role.toLowerCase()} (from ${source})`, at: now });
    }
    return user;
  });
}

/**
 * Gives the configured role to users who already have an account, so a login
 * added to ADMIN_LOGINS / STAFF_LOGINS works without signing out and in again.
 * Like sign-in, it only raises roles, never lowers them. Safe to run many times.
 */
export async function syncConfiguredRoles(now = new Date()): Promise<{ promoted: string[] }> {
  const promoted: string[] = [];
  const targets: [Role, string[], Role[]][] = [
    ["ADMIN", env.adminLogins, ["STUDENT", "STAFF"]],
    ["STAFF", env.staffLogins.filter((l) => !env.adminLogins.includes(l)), ["STUDENT"]],
  ];
  for (const [role, logins, from] of targets) {
    if (!logins.length) continue;
    await db.$transaction(async (tx) => {
      const users = await tx.user.findMany({ where: { login: { in: logins }, role: { in: from } }, select: { id: true, login: true, role: true } });
      for (const u of users) {
        const { count } = await tx.user.updateMany({ where: { id: u.id, role: u.role }, data: { role } });
        if (!count) continue;
        await recordAudit(tx, {
          action: "ROLE_CHANGED",
          targetId: u.id,
          detail: `${u.role.toLowerCase()} → ${role.toLowerCase()} (from ${role === "ADMIN" ? "ADMIN_LOGINS" : "STAFF_LOGINS"})`,
          at: now,
        });
        promoted.push(`@${u.login} → ${role.toLowerCase()}`);
      }
    });
  }
  return { promoted };
}
