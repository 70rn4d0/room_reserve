import "server-only";
import { openingFor, type DayOpening, type Interval } from "@/lib/availability";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { LIVE_STATUSES } from "@/lib/booking/state";
import { addDays, fromLocal, weekdayOf } from "@/lib/time";

/** The MVP has one room; the schema already supports more. */
export async function getMainRoom() {
  const room = await db.room.findFirst({ where: { isActive: true }, orderBy: { name: "asc" }, include: { keys: true } });
  if (!room) throw new DomainError("No room is configured yet. Run `npm run db:seed`.", "NO_ROOM");
  return room;
}

export function dayBounds(date: string, timeZone: string): { start: Date; end: Date } {
  return { start: fromLocal(date, 0, timeZone), end: fromLocal(addDays(date, 1), 0, timeZone) };
}

/** Minutes from local midnight of `date` (can exceed 1440 or be negative). */
export function minutesInDay(instant: Date, dayStart: Date): number {
  return Math.round((instant.getTime() - dayStart.getTime()) / 60_000);
}

/** Inside a transaction, pass it as `client`: a second connection could exhaust the pool. */
export async function getOpening(roomId: string, dates: string[], client: Tx = db): Promise<Map<string, DayOpening>> {
  const [rules, exceptions] = await Promise.all([
    client.availabilityRule.findMany({ where: { roomId } }),
    client.availabilityException.findMany({ where: { roomId, date: { in: dates } } }),
  ]);
  return new Map(dates.map((d) => [d, openingFor(d, weekdayOf(d), rules, exceptions)]));
}

export type DayBooking = {
  id: number;
  userId: string;
  login: string;
  avatarUrl: string | null;
  status: (typeof LIVE_STATUSES)[number];
  start: number;
  end: number;
  bufferEnd: number;
};

/** Live bookings of a local day, in local minutes. Pass the transaction as `client` when inside one. */
export async function getDayBookings(roomId: string, date: string, timeZone: string, client: Tx = db): Promise<DayBooking[]> {
  const { start, end } = dayBounds(date, timeZone);
  const rows = await client.booking.findMany({
    where: { roomId, status: { in: LIVE_STATUSES }, startAt: { lt: end }, bufferEndAt: { gt: start } },
    include: { user: { select: { login: true, avatarUrl: true } } },
    orderBy: { startAt: "asc" },
  });
  return rows.map((b) => ({
    id: b.id,
    userId: b.userId,
    login: b.user.login,
    avatarUrl: b.user.avatarUrl,
    status: b.status as DayBooking["status"],
    start: minutesInDay(b.startAt, start),
    end: minutesInDay(b.endAt, start),
    bufferEnd: minutesInDay(b.bufferEndAt, start),
  }));
}

export function busyOf(bookings: DayBooking[], excludeId?: number): Interval[] {
  return bookings.filter((b) => b.id !== excludeId).map((b) => ({ start: b.start, end: b.bufferEnd }));
}
