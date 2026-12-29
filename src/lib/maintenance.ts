import "server-only";
// Time-based transitions, run every minute by the scheduler (src/lib/scheduler.ts).
// Idempotent: running it twice, or on two servers at once, changes nothing more
// (status updates are guarded by the current status, strikes are unique per booking).

import { assertTransition } from "@/lib/booking/state";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { addStrike } from "@/lib/strikes";

export type MaintenanceResult = { noShows: number; suspensions: number; expiredSessions: number };

export async function runMaintenance(now = new Date()): Promise<MaintenanceResult> {
  const settings = await getSettings();
  const graceCutoff = new Date(now.getTime() - settings.pickupGraceMinutes * 60_000);

  // Key never picked up: past the grace period, or the booking already ended. The grace
  // period of a slot booked after it started runs from the moment it was booked.
  const due = await db.booking.findMany({
    where: { status: "CONFIRMED", OR: [{ startAt: { lte: graceCutoff }, createdAt: { lte: graceCutoff } }, { endAt: { lte: now } }] },
    select: { id: true, userId: true },
    orderBy: { startAt: "asc" },
    take: 200,
  });

  let noShows = 0;
  let suspensions = 0;
  for (const booking of due) {
    const outcome = await db.$transaction(async (tx) => {
      assertTransition("CONFIRMED", "NO_SHOW");
      const { count } = await tx.booking.updateMany({
        where: { id: booking.id, status: "CONFIRMED" },
        data: { status: "NO_SHOW", cancelledAt: now, cancelReason: `Key not picked up within ${settings.pickupGraceMinutes} min` },
      });
      if (count === 0) return null; // someone else handled it first
      return addStrike(tx, { userId: booking.userId, bookingId: booking.id, reason: "NO_SHOW", now }, settings);
    });
    if (outcome) noShows++;
    if (outcome?.suspendedUntil) suspensions++;
  }

  const { count: expiredSessions } = await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  return { noShows, suspensions, expiredSessions };
}
