import "server-only";
// The physical key. "Lock" = the Bocal hands the key to the student with the
// booking (the room is locked for everyone else). "Unlock" = the key is back
// at the Bocal and the room is free again. Only staff can do either.

import { assertRole } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { assertTransition } from "@/lib/booking/state";
import { db, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { getMainRoom } from "@/lib/rooms";
import { getSettings } from "@/lib/settings";
import { addStrike } from "@/lib/strikes";
import { formatDuration, formatTime } from "@/lib/time";

type Actor = Pick<SessionUser, "id" | "role" | "login">;

async function lockKeyRow(tx: Tx, roomId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "RoomKey" WHERE "roomId" = ${roomId} ORDER BY label LIMIT 1 FOR UPDATE`;
  if (!rows[0]) throw new DomainError("This room has no key configured.", "NO_KEY");
  return tx.roomKey.findUniqueOrThrow({ where: { id: rows[0].id }, include: { holder: { select: { login: true } } } });
}

/** Hands the key to the student of `bookingId`. */
export async function lockKey(actor: Actor, bookingId: number, now = new Date()) {
  assertRole(actor, "STAFF");
  const [room, settings] = await Promise.all([getMainRoom(), getSettings()]);

  return db.$transaction(async (tx) => {
    const key = await lockKeyRow(tx, room.id);
    if (key.status === "WITH_STUDENT") throw new DomainError(`The key is already with @${key.holder?.login}. Unlock it when they return it.`, "KEY_OUT");
    if (key.status === "LOST") throw new DomainError("The key is marked as lost.", "KEY_LOST");

    const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { user: { select: { login: true } } } });
    if (!booking || booking.roomId !== room.id) throw new DomainError(`Booking #${bookingId} not found.`, "NOT_FOUND");
    assertTransition(booking.status, "ACTIVE");

    const earliest = new Date(booking.startAt.getTime() - settings.pickupEarlyMinutes * 60_000);
    if (now < earliest) {
      throw new DomainError(
        `Too early: @${booking.user.login} can get the key from ${formatTime(earliest, env.timeZone)} (booking starts ${formatTime(booking.startAt, env.timeZone)}).`,
        "TOO_EARLY",
      );
    }
    if (now >= booking.endAt) throw new DomainError(`Booking #${booking.id} has already ended.`, "ENDED");

    // Guarded by status: the no-show job may have released this booking a moment ago.
    const { count } = await tx.booking.updateMany({ where: { id: booking.id, status: "CONFIRMED" }, data: { status: "ACTIVE", pickedUpAt: now } });
    if (count === 0) throw new DomainError(`Booking #${booking.id} was just marked as a no-show. Ask @${booking.user.login} to book again.`, "CHANGED");
    await tx.roomKey.update({
      where: { id: key.id },
      data: { status: "WITH_STUDENT", holderId: booking.userId, heldSince: now, bookingId: booking.id },
    });
    await tx.keyEvent.create({
      data: { keyId: key.id, bookingId: booking.id, action: "LOCKED", studentId: booking.userId, staffId: actor.id, at: now },
    });
    return { login: booking.user.login, bookingId: booking.id, dueAt: booking.endAt };
  });
}

/** The key is back at the Bocal: completes the booking and frees the room. */
export async function unlockKey(actor: Actor, now = new Date()) {
  assertRole(actor, "STAFF");
  const [room, settings] = await Promise.all([getMainRoom(), getSettings()]);

  return db.$transaction(async (tx) => {
    const key = await lockKeyRow(tx, room.id);
    if (key.status !== "WITH_STUDENT" || !key.holderId) throw new DomainError("The key is already at the Bocal.", "KEY_HOME");

    let note: string | null = null;
    let lateMinutes = 0;
    let strike = false;
    let suspendedUntil: Date | null = null;
    if (key.bookingId !== null) {
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: key.bookingId } });
      assertTransition(booking.status, "COMPLETED");
      await tx.booking.update({ where: { id: booking.id }, data: { status: "COMPLETED", returnedAt: now } });
      const diff = Math.round((now.getTime() - booking.endAt.getTime()) / 60_000);
      if (diff > 0) {
        lateMinutes = diff;
        note = `Returned ${formatDuration(diff)} late`;
        if (diff > settings.lateToleranceMinutes) {
          const outcome = await addStrike(tx, { userId: booking.userId, bookingId: booking.id, reason: "LATE_RETURN", note, now }, settings);
          strike = outcome.created;
          suspendedUntil = outcome.suspendedUntil;
        }
      } else if (diff < 0) {
        note = `Returned ${formatDuration(-diff)} early`;
      }
    }

    await tx.roomKey.update({
      where: { id: key.id },
      data: { status: "AT_BOCAL", holderId: null, heldSince: null, bookingId: null },
    });
    await tx.keyEvent.create({
      data: { keyId: key.id, bookingId: key.bookingId, action: "UNLOCKED", studentId: key.holderId, staffId: actor.id, at: now, note },
    });
    return { login: key.holder?.login ?? "?", lateMinutes, strike, suspendedUntil };
  });
}

/**
 * The booking the Bocal should hand the key over for, given a student login:
 * their reserved booking that is in progress or starts soonest today.
 */
export async function findLockableBooking(login: string, now = new Date()) {
  const settings = await getSettings();
  const user = await db.user.findUnique({ where: { login: login.toLowerCase().replace(/^@/, "") } });
  if (!user) throw new DomainError(`No user @${login.replace(/^@/, "")} on the platform.`, "NOT_FOUND");
  const booking = await db.booking.findFirst({
    where: {
      userId: user.id,
      status: "CONFIRMED",
      endAt: { gt: now },
      startAt: { lte: new Date(now.getTime() + settings.pickupEarlyMinutes * 60_000) },
    },
    orderBy: { startAt: "asc" },
  });
  if (!booking) {
    const next = await db.booking.findFirst({
      where: { userId: user.id, status: "CONFIRMED", endAt: { gt: now } },
      orderBy: { startAt: "asc" },
    });
    if (next) {
      throw new DomainError(
        `@${user.login}'s next booking (#${next.id}) starts at ${formatTime(next.startAt, env.timeZone)}; the key can be given ${settings.pickupEarlyMinutes} min before.`,
        "TOO_EARLY",
      );
    }
    throw new DomainError(`@${user.login} has no booking right now.`, "NO_BOOKING");
  }
  return booking;
}

export async function getKeyLog(take = 50) {
  return db.keyEvent.findMany({
    orderBy: { at: "desc" },
    take,
    include: {
      student: { select: { login: true } },
      staff: { select: { login: true } },
      key: { select: { label: true } },
    },
  });
}
