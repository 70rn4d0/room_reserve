import "server-only";
// Fairness (IDEA.md §5.5): strikes for no-shows and late returns, and automatic
// suspensions (right after the offence, or at the strike limit) set by admins.

import { recordAudit } from "@/lib/audit";
import { assertTransition } from "@/lib/booking/state";
import { db, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import type { BookingSettings } from "@/lib/settings-defaults";
import { formatDateShort, toLocal } from "@/lib/time";
import type { StrikeReason } from "@/generated/prisma/enums";

const DAY = 86_400_000;

export const STRIKE_LABEL: Record<StrikeReason, string> = {
  NO_SHOW: "No-show",
  LATE_RETURN: "Late key return",
  MANUAL: "Added by staff",
};

/** Strikes that still count: not removed and not expired. */
export function activeStrikeWhere(now: Date) {
  return { removedAt: null, expiresAt: { gt: now } };
}

export type StrikeInput = {
  userId: string;
  bookingId?: number | null;
  reason: StrikeReason;
  note?: string | null;
  /** null = added automatically by a rule. */
  createdById?: string | null;
  now: Date;
};

export type StrikeOutcome = { created: boolean; suspendedUntil: Date | null };

/** Days a single offence of this kind suspends for (0 = strike only). Manual strikes never suspend by themselves. */
export function offenceSuspensionDays(reason: StrikeReason, settings: BookingSettings): number {
  if (reason === "NO_SHOW") return settings.noShowSuspensionDays;
  if (reason === "LATE_RETURN") return settings.lateReturnSuspensionDays;
  return 0;
}

/**
 * Adds a strike, then suspends the student when the offence itself suspends
 * (no-show, late return) or when they reach the strike limit; the longer one
 * wins. Idempotent for automatic strikes: a booking gets at most one strike per
 * reason, so it can never suspend twice.
 */
export async function addStrike(tx: Tx, input: StrikeInput, settings: BookingSettings): Promise<StrikeOutcome> {
  const { userId, bookingId = null, reason, note = null, createdById = null, now } = input;
  // Serialize per student so two strikes at once cannot both miss the threshold.
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;

  const { count } = await tx.strike.createMany({
    data: [{ userId, bookingId, reason, note, createdById, createdAt: now, expiresAt: new Date(now.getTime() + settings.strikeExpiryDays * DAY) }],
    skipDuplicates: true,
  });
  if (count === 0) return { created: false, suspendedUntil: null };

  const what = `${STRIKE_LABEL[reason]}${bookingId ? ` (booking #${bookingId})` : ""}`;
  await recordAudit(tx, { action: "STRIKE_ADDED", actorId: createdById, targetId: userId, detail: `${what}${note ? ` — ${note}` : ""}`, at: now });

  const reasons: { days: number; why: string }[] = [];
  const offenceDays = offenceSuspensionDays(reason, settings);
  if (offenceDays > 0) reasons.push({ days: offenceDays, why: what });
  if (settings.strikesToSuspend > 0) {
    const active = await tx.strike.count({ where: { userId, ...activeStrikeWhere(now) } });
    if (active >= settings.strikesToSuspend) reasons.push({ days: settings.suspensionDays, why: `${active} active strikes` });
  }
  if (!reasons.length) return { created: true, suspendedUntil: null };

  const longest = reasons.reduce((a, b) => (b.days > a.days ? b : a));
  const until = new Date(now.getTime() + longest.days * DAY);
  const suspendedUntil = await applySuspension(tx, { userId, until, actorId: null, reason: longest.why, now, extendOnly: true });
  return { created: true, suspendedUntil };
}

/**
 * Suspends booking access until `until` and releases the student's reserved
 * bookings in that period so others can use the room.
 */
export async function applySuspension(
  tx: Tx,
  { userId, until, actorId, reason, now, extendOnly }: { userId: string; until: Date; actorId: string | null; reason: string; now: Date; extendOnly: boolean },
): Promise<Date> {
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { suspendedUntil: true } });
  if (extendOnly && user.suspendedUntil && user.suspendedUntil >= until) return user.suspendedUntil;

  await tx.user.update({ where: { id: userId }, data: { suspendedUntil: until } });

  assertTransition("CONFIRMED", "CANCELLED");
  const { count: cancelled } = await tx.booking.updateMany({
    // Includes a booking already in progress whose key was not picked up yet.
    where: { userId, status: "CONFIRMED", endAt: { gt: now }, startAt: { lt: until } },
    data: { status: "CANCELLED", cancelledAt: now, cancelledById: actorId, cancelReason: "Booking access suspended" },
  });

  await recordAudit(tx, {
    action: "SUSPENDED",
    actorId,
    targetId: userId,
    detail: `Until ${formatDateShort(toLocal(until, env.timeZone).date)} — ${reason}${cancelled ? ` · ${cancelled} booking${cancelled > 1 ? "s" : ""} cancelled` : ""}`,
    at: now,
  });
  return until;
}

export async function listStrikes(userId: string, take = 50) {
  return db.strike.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    include: { createdBy: { select: { login: true } }, removedBy: { select: { login: true } } },
  });
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** The fairness rules in plain words, for students (web and terminal). */
export function fairnessRules(settings: BookingSettings): string[] {
  const rules: string[] = [];
  const noShow = settings.noShowSuspensionDays;
  const late = settings.lateReturnSuspensionDays;
  rules.push(
    noShow > 0
      ? `Not picking up the key within ${settings.pickupGraceMinutes} min of your start blocks booking for ${days(noShow)}.`
      : `Not picking up the key within ${settings.pickupGraceMinutes} min of your start gives a strike.`,
  );
  rules.push(
    late > 0
      ? `Returning the key more than ${settings.lateToleranceMinutes} min late blocks booking for ${days(late)}.`
      : `Returning the key more than ${settings.lateToleranceMinutes} min late gives a strike.`,
  );
  if (settings.strikesToSuspend > 0) rules.push(`${settings.strikesToSuspend} strikes block booking for ${days(settings.suspensionDays)}. Strikes expire after ${days(settings.strikeExpiryDays)}.`);
  return rules;
}
