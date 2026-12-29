import "server-only";
// User management for the Bocal and admins: search, strikes, suspensions, roles.
// Every function re-checks the actor's role (never trust the caller).

import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { assertRole, hasRole } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { isListedAbove } from "@/lib/auth/users";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { MAX_SUSPENSION_DAYS } from "@/lib/settings-defaults";
import { activeStrikeWhere, addStrike, applySuspension, STRIKE_LABEL } from "@/lib/strikes";
import { formatDateShort, toLocal } from "@/lib/time";
import type { Prisma, Role } from "@/generated/prisma/client";

type Actor = Pick<SessionUser, "id" | "role" | "login">;

const DAY = 86_400_000;
const ROLE_NAME: Record<Role, string> = { STUDENT: "student", STAFF: "staff", ADMIN: "admin" };

export const LoginSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/^@/, "").toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9-]{2,20}$/, "That is not a valid 42 login."));
const NoteSchema = z.string().trim().min(2, "Add a short reason.").max(200, "Keep the reason under 200 characters.");
export const USER_FILTERS = ["all", "students", "staff", "suspended", "strikes"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

async function findUserByLogin(login: string) {
  const l = LoginSchema.parse(login);
  const user = await db.user.findUnique({ where: { login: l } });
  if (!user) throw new DomainError(`No user @${l}. They must sign in once first.`, "NOT_FOUND");
  return user;
}

/** Staff may act on students; only admins may act on staff. Nobody acts on themselves. */
function assertCanManage(actor: Actor, target: { id: string; role: Role; login: string }) {
  if (target.id === actor.id) throw new DomainError("You cannot do this to your own account.", "SELF");
  if (target.role !== "STUDENT" && !hasRole(actor, "ADMIN")) throw new DomainError(`Only admins can manage @${target.login} (${ROLE_NAME[target.role]}).`, "FORBIDDEN");
}

// ---------------------------------------------------------------- reading

export async function listUsers({ query = "", filter = "all" }: { query?: string; filter?: UserFilter }, now = new Date()) {
  const q = query.trim().replace(/^@/, "").slice(0, 40);
  const where: Prisma.UserWhereInput = {
    ...(q ? { OR: [{ login: { contains: q, mode: "insensitive" } }, { displayName: { contains: q, mode: "insensitive" } }] } : {}),
    ...(filter === "students" ? { role: "STUDENT" } : {}),
    ...(filter === "staff" ? { role: { in: ["STAFF", "ADMIN"] } } : {}),
    ...(filter === "suspended" ? { suspendedUntil: { gt: now } } : {}),
    ...(filter === "strikes" ? { strikes: { some: activeStrikeWhere(now) } } : {}),
  };
  return db.user.findMany({
    where,
    orderBy: [{ lastLoginAt: "desc" }],
    take: 100,
    select: {
      id: true,
      login: true,
      displayName: true,
      avatarUrl: true,
      role: true,
      suspendedUntil: true,
      lastLoginAt: true,
      _count: {
        select: {
          strikes: { where: activeStrikeWhere(now) },
          bookings: { where: { startAt: { gte: new Date(now.getTime() - 30 * DAY) }, status: { not: "CANCELLED" } } },
        },
      },
    },
  });
}

export async function getUserDetail(login: string, now = new Date()) {
  const user = await findUserByLogin(login);
  const [strikes, bookings, byStatus] = await Promise.all([
    db.strike.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      include: { createdBy: { select: { login: true } }, removedBy: { select: { login: true } } },
    }),
    db.booking.findMany({ where: { userId: user.id }, orderBy: { startAt: "desc" }, take: 15 }),
    db.booking.groupBy({ by: ["status"], where: { userId: user.id }, _count: true }),
  ]);
  const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count])) as Partial<Record<string, number>>;
  const activeStrikes = strikes.filter((s) => !s.removedAt && s.expiresAt > now).length;
  return { user, strikes, bookings, counts, activeStrikes };
}

/** Numbers for the management page. */
export async function getOverview(now = new Date()) {
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const [students, staff, suspended, activeStrikes, week, activeUsers] = await Promise.all([
    db.user.count({ where: { role: "STUDENT" } }),
    db.user.count({ where: { role: { in: ["STAFF", "ADMIN"] } } }),
    db.user.count({ where: { suspendedUntil: { gt: now } } }),
    db.strike.count({ where: activeStrikeWhere(now) }),
    db.booking.groupBy({ by: ["status"], where: { startAt: { gte: weekAgo, lte: now } }, _count: true }),
    // Students who made a booking in the last 7 days.
    db.booking.findMany({ where: { createdAt: { gte: weekAgo } }, distinct: ["userId"], select: { userId: true } }),
  ]);
  const c = Object.fromEntries(week.map((s) => [s.status, s._count])) as Partial<Record<string, number>>;
  const used = (c.COMPLETED ?? 0) + (c.ACTIVE ?? 0);
  const noShows = c.NO_SHOW ?? 0;
  return {
    students,
    staff,
    suspended,
    activeStrikes,
    activeUsers: activeUsers.length,
    weekBookings: used + noShows,
    weekNoShows: noShows,
    noShowRate: used + noShows ? Math.round((noShows / (used + noShows)) * 100) : 0,
  };
}

// ---------------------------------------------------------------- changing

export async function setRole(actor: Actor, login: string, role: Role, now = new Date()) {
  assertRole(actor, "ADMIN");
  const target = await findUserByLogin(login);
  if (target.id === actor.id) throw new DomainError("You cannot change your own role.", "SELF");
  if (target.role === role) return target;
  if (isListedAbove(target.login, role)) {
    throw new DomainError(`@${target.login} gets their role from ADMIN_LOGINS / STAFF_LOGINS. Remove them there and restart the app first.`, "LISTED");
  }

  return db.$transaction(async (tx) => {
    // Lock the admins so two admins cannot demote each other at the same moment.
    await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'ADMIN' ORDER BY id FOR UPDATE`;
    if (target.role === "ADMIN" && (await tx.user.count({ where: { role: "ADMIN" } })) <= 1) {
      throw new DomainError("There must always be at least one admin.", "LAST_ADMIN");
    }
    const updated = await tx.user.update({ where: { id: target.id }, data: { role } });
    await recordAudit(tx, { action: "ROLE_CHANGED", actorId: actor.id, targetId: target.id, detail: `${ROLE_NAME[target.role]} → ${ROLE_NAME[role]}`, at: now });
    return updated;
  });
}

export async function suspendUser(actor: Actor, login: string, days: number, reason: string, now = new Date()) {
  assertRole(actor, "STAFF");
  const d = z.number().int().min(1, "At least 1 day.").max(MAX_SUSPENSION_DAYS, `At most ${MAX_SUSPENSION_DAYS} days.`).parse(days);
  const why = NoteSchema.parse(reason);
  const target = await findUserByLogin(login);
  assertCanManage(actor, target);
  const until = new Date(now.getTime() + d * DAY);
  await db.$transaction((tx) => applySuspension(tx, { userId: target.id, until, actorId: actor.id, reason: why, now, extendOnly: false }));
  return { login: target.login, until, untilLabel: formatDateShort(toLocal(until, env.timeZone).date) };
}

export async function liftSuspension(actor: Actor, login: string, now = new Date()) {
  assertRole(actor, "STAFF");
  const target = await findUserByLogin(login);
  assertCanManage(actor, target);
  if (!target.suspendedUntil || target.suspendedUntil <= now) throw new DomainError(`@${target.login} is not suspended.`, "NOT_SUSPENDED");
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { suspendedUntil: null } });
    await recordAudit(tx, { action: "SUSPENSION_LIFTED", actorId: actor.id, targetId: target.id, detail: "Booking access restored", at: now });
  });
  return { login: target.login };
}

export async function addManualStrike(actor: Actor, login: string, note: string, now = new Date()) {
  assertRole(actor, "STAFF");
  const why = NoteSchema.parse(note);
  const target = await findUserByLogin(login);
  assertCanManage(actor, target);
  const settings = await getSettings();
  const outcome = await db.$transaction((tx) => addStrike(tx, { userId: target.id, reason: "MANUAL", note: why, createdById: actor.id, now }, settings));
  return { login: target.login, ...outcome, suspendedLabel: outcome.suspendedUntil ? formatDateShort(toLocal(outcome.suspendedUntil, env.timeZone).date) : null };
}

/** Strikes are never deleted: they are marked as removed, with who and why. */
export async function removeStrike(actor: Actor, strikeId: number, note: string, now = new Date()) {
  assertRole(actor, "STAFF");
  const id = z.number().int().positive().parse(strikeId);
  const why = NoteSchema.parse(note);
  const strike = await db.strike.findUnique({ where: { id }, include: { user: true } });
  if (!strike) throw new DomainError(`Strike #${id} not found.`, "NOT_FOUND");
  assertCanManage(actor, strike.user);
  if (strike.removedAt) throw new DomainError(`Strike #${id} was already removed.`, "ALREADY_REMOVED");

  await db.$transaction(async (tx) => {
    const { count } = await tx.strike.updateMany({ where: { id, removedAt: null }, data: { removedAt: now, removedById: actor.id, removedNote: why } });
    if (count === 0) throw new DomainError(`Strike #${id} was already removed.`, "ALREADY_REMOVED");
    await recordAudit(tx, {
      action: "STRIKE_REMOVED",
      actorId: actor.id,
      targetId: strike.userId,
      detail: `#${id} ${STRIKE_LABEL[strike.reason]} — ${why}`,
      at: now,
    });
  });
  return { login: strike.user.login };
}
