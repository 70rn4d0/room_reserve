import "server-only";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { FtMe } from "@/lib/auth/campus";
import type { Role, User } from "@/generated/prisma/client";

const RANK: Record<Role, number> = { STUDENT: 0, STAFF: 1, ADMIN: 2 };

/** Role granted by configuration: ADMIN_LOGINS, STAFF_LOGINS, or the 42 staff flag. */
export function configuredRole(login: string, isFtStaff: boolean): Role {
  const l = login.toLowerCase();
  if (env.adminLogins.includes(l)) return "ADMIN";
  if (env.staffLogins.includes(l) || isFtStaff) return "STAFF";
  return "STUDENT";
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

/** Creates or refreshes the local user from a 42 profile. Never lowers a role set in the app. */
export async function upsertFtUser(me: FtMe): Promise<User> {
  const login = me.login.toLowerCase();
  const fromConfig = configuredRole(login, me["staff?"] === true);
  const profile = {
    login,
    displayName: me.usual_full_name || me.displayname || login,
    email: me.email ?? null,
    avatarUrl: safeAvatarUrl(me.image?.versions?.medium ?? me.image?.link),
    lastLoginAt: new Date(),
  };
  const existing = await db.user.findUnique({ where: { ftId: me.id } });
  if (!existing) return db.user.create({ data: { ftId: me.id, role: fromConfig, ...profile } });
  const role = RANK[fromConfig] > RANK[existing.role] ? fromConfig : existing.role;
  return db.user.update({ where: { id: existing.id }, data: { ...profile, role } });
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
