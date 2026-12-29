import "server-only";
import { assertRole, hasRole } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { checkBooking, type BookingRequest } from "@/lib/booking/rules";
import { assertTransition, LIVE_STATUSES } from "@/lib/booking/state";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { busyOf, dayBounds, getDayBookings, getMainRoom, getOpening } from "@/lib/rooms";
import { getSettings } from "@/lib/settings";
import { addStrike } from "@/lib/strikes";
import { formatDateShort, formatMinutes, fromLocal, isValidDate, toLocal } from "@/lib/time";

type Actor = Pick<SessionUser, "id" | "role" | "login">;

/** Postgres exclusion_violation (23P01) from the Booking_no_overlap constraint. */
export function isOverlapError(error: unknown): boolean {
  const seen = new Set<unknown>();
  const visit = (e: unknown): boolean => {
    if (!e || typeof e !== "object" || seen.has(e)) return false;
    seen.add(e);
    const text = `${(e as { message?: string }).message ?? ""} ${(e as { code?: string }).code ?? ""} ${(e as { originalCode?: string }).originalCode ?? ""}`;
    if (/23P01|Booking_no_overlap|exclusion constraint/i.test(text)) return true;
    return Object.values(e).some(visit) || visit((e as { cause?: unknown }).cause);
  };
  return visit(error);
}

/** Creates a booking for the actor after checking every rule. */
export async function createBooking(actor: Actor, req: BookingRequest, now = new Date()) {
  if (!isValidDate(req.date)) throw new DomainError("That date is not valid. Use YYYY-MM-DD.");
  const tz = env.timeZone;
  const [settings, room] = await Promise.all([getSettings(), getMainRoom()]);
  const startAt = fromLocal(req.date, req.startMin, tz);
  const endAt = fromLocal(req.date, req.startMin + req.durationMin, tz);
  const bufferEndAt = new Date(endAt.getTime() + settings.bufferMinutes * 60_000);

  try {
    return await db.$transaction(async (tx) => {
      // Serialize this student's concurrent requests so limits can't be raced.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.id} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor.id } });
      if (user.suspendedUntil && user.suspendedUntil > now) {
        throw new DomainError(`Your booking access is suspended until ${formatDateShort(toLocal(user.suspendedUntil, tz).date)}.`, "SUSPENDED");
      }

      const { start: dayStart, end: dayEnd } = dayBounds(req.date, tz);
      const [opening, dayBookings, mineThatDay, upcoming] = await Promise.all([
        getOpening(room.id, [req.date], tx).then((m) => m.get(req.date)!),
        getDayBookings(room.id, req.date, tz, tx),
        tx.booking.findMany({
          where: { userId: actor.id, status: { in: [...LIVE_STATUSES, "COMPLETED"] }, startAt: { gte: dayStart, lt: dayEnd } },
          select: { startAt: true, endAt: true },
        }),
        tx.booking.count({ where: { userId: actor.id, status: { in: LIVE_STATUSES }, endAt: { gt: now } } }),
      ]);

      const problem = checkBooking(req, {
        now: toLocal(now, tz),
        settings,
        windows: opening.windows,
        closedReason: opening.closedReason,
        busy: busyOf(dayBookings),
        userMinutesThatDay: mineThatDay.reduce((sum, b) => sum + (b.endAt.getTime() - b.startAt.getTime()) / 60_000, 0),
        userUpcomingCount: upcoming,
      });
      if (problem) throw new DomainError(problem, "RULE");

      return tx.booking.create({
        data: { roomId: room.id, userId: actor.id, startAt, endAt, bufferEndAt, createdAt: now },
      });
    });
  } catch (error) {
    if (isOverlapError(error)) {
      throw new DomainError(`Someone just booked ${formatMinutes(req.startMin)}. Please pick another time.`, "OVERLAP");
    }
    throw error;
  }
}

/** Students cancel their own reserved bookings before they start (later would dodge the no-show); staff can cancel any reserved booking. */
export async function cancelBooking(actor: Actor, bookingId: number, reason?: string, now = new Date()) {
  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  const isStaff = hasRole(actor, "STAFF");
  if (!booking || (!isStaff && booking.userId !== actor.id)) throw new DomainError(`Booking #${bookingId} not found.`, "NOT_FOUND");
  assertTransition(booking.status, "CANCELLED");
  if (!isStaff && booking.startAt <= now) throw new DomainError("This booking has already started. Ask the Bocal to cancel it.", "STARTED");

  return db.booking.update({
    where: { id: bookingId, status: "CONFIRMED" },
    data: {
      status: "CANCELLED",
      cancelledAt: now,
      cancelledById: actor.id,
      cancelReason: reason?.trim() || (booking.userId === actor.id ? "Cancelled by student" : `Cancelled by @${actor.login}`),
    },
  });
}

/** Staff mark a booking whose key was never picked up. Gives the student a strike. */
export async function markNoShow(actor: Actor, bookingId: number, now = new Date()) {
  assertRole(actor, "STAFF");
  const [booking, settings] = await Promise.all([db.booking.findUnique({ where: { id: bookingId } }), getSettings()]);
  if (!booking) throw new DomainError(`Booking #${bookingId} not found.`, "NOT_FOUND");
  assertTransition(booking.status, "NO_SHOW");
  if (booking.startAt > now) throw new DomainError("This booking has not started yet.");
  return db.$transaction(async (tx) => {
    const { count } = await tx.booking.updateMany({
      where: { id: bookingId, status: "CONFIRMED" },
      data: { status: "NO_SHOW", cancelledAt: now, cancelledById: actor.id, cancelReason: "Key not picked up" },
    });
    if (count === 0) throw new DomainError(`Booking #${bookingId} just changed. Refresh and try again.`, "CHANGED");
    return addStrike(tx, { userId: booking.userId, bookingId, reason: "NO_SHOW", now }, settings);
  });
}

const bookingInclude = { user: { select: { login: true, avatarUrl: true, displayName: true } } } as const;

export async function listUpcomingForUser(userId: string, now = new Date()) {
  return db.booking.findMany({
    where: { userId, status: { in: LIVE_STATUSES }, endAt: { gt: now } },
    orderBy: { startAt: "asc" },
    include: bookingInclude,
  });
}

export async function listPastForUser(userId: string, now = new Date(), take = 20) {
  return db.booking.findMany({
    where: { userId, OR: [{ status: { notIn: LIVE_STATUSES } }, { endAt: { lte: now } }] },
    orderBy: { startAt: "desc" },
    take,
    include: bookingInclude,
  });
}

/** All bookings of a local day (any status), for the Bocal desk and `today`. */
export async function listBookingsOfDay(date: string) {
  const room = await getMainRoom();
  const { start, end } = dayBounds(date, env.timeZone);
  return db.booking.findMany({
    where: { roomId: room.id, startAt: { gte: start, lt: end } },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    include: bookingInclude,
  });
}
