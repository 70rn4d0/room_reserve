import "server-only";
import { fitsIn } from "@/lib/availability";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getMainRoom, getOpening } from "@/lib/rooms";
import { getSettings } from "@/lib/settings";
import { formatDateRelative, formatTime, toLocal } from "@/lib/time";

export type RoomState =
  | "FREE" // open, nobody booked now, key at the Bocal
  | "RESERVED" // a booking is about to start / started, key not picked up yet
  | "IN_USE" // key is with a student
  | "OVERDUE" // key is with a student after their booking ended
  | "CLOSED" // outside opening hours, key at the Bocal
  | "KEY_LOST";

export type PersonRef = { login: string; avatarUrl: string | null };

export type RoomStatus = {
  roomName: string;
  roomLocation: string | null;
  state: RoomState;
  /** The key holder (IN_USE / OVERDUE) or the student expected (RESERVED). */
  person: PersonRef | null;
  bookingId: number | null;
  since: string | null; // ISO
  until: string | null; // ISO
  overdueMinutes: number;
  next: { bookingId: number; person: PersonRef; startAt: string; endAt: string; label: string } | null;
  now: string; // ISO, server time used for this snapshot
  /** Pre-formatted in the school's time zone, so browsers never need time-zone data. */
  sinceLabel: string | null;
  untilLabel: string | null;
};

export async function getRoomStatus(now = new Date()): Promise<RoomStatus> {
  const status = await computeRoomStatus(now);
  const fmt = (iso: string | null) => (iso ? formatTime(new Date(iso), env.timeZone) : null);
  return { ...status, sinceLabel: fmt(status.since), untilLabel: fmt(status.until) };
}

async function computeRoomStatus(now: Date): Promise<Omit<RoomStatus, "sinceLabel" | "untilLabel">> {
  const [room, settings] = await Promise.all([getMainRoom(), getSettings()]);
  const key = await db.roomKey.findFirst({
    where: { roomId: room.id },
    orderBy: { label: "asc" },
    include: { holder: { select: { login: true, avatarUrl: true } }, booking: true },
  });
  const pickupFrom = new Date(now.getTime() + settings.pickupEarlyMinutes * 60_000);
  const [current, next] = await Promise.all([
    db.booking.findFirst({
      where: { roomId: room.id, status: "CONFIRMED", startAt: { lte: pickupFrom }, endAt: { gt: now } },
      orderBy: { startAt: "asc" },
      include: { user: { select: { login: true, avatarUrl: true } } },
    }),
    db.booking.findFirst({
      where: { roomId: room.id, status: "CONFIRMED", startAt: { gt: now } },
      orderBy: { startAt: "asc" },
      include: { user: { select: { login: true, avatarUrl: true } } },
    }),
  ]);

  const base = {
    roomName: room.name,
    roomLocation: room.location,
    now: now.toISOString(),
    overdueMinutes: 0,
    next:
      next && next.id !== current?.id
        ? {
            bookingId: next.id,
            person: next.user,
            startAt: next.startAt.toISOString(),
            endAt: next.endAt.toISOString(),
            label: `${formatDateRelative(toLocal(next.startAt, env.timeZone).date, toLocal(now, env.timeZone).date)} ${formatTime(next.startAt, env.timeZone)}–${formatTime(next.endAt, env.timeZone)}`,
          }
        : null,
  };

  if (key?.status === "LOST") return { ...base, state: "KEY_LOST", person: null, bookingId: null, since: null, until: null };

  if (key?.status === "WITH_STUDENT" && key.holder) {
    const until = key.booking?.endAt ?? null;
    const overdue = until ? Math.max(0, Math.floor((now.getTime() - until.getTime()) / 60_000)) : 0;
    return {
      ...base,
      state: until && now > until ? "OVERDUE" : "IN_USE",
      person: key.holder,
      bookingId: key.bookingId,
      since: key.heldSince?.toISOString() ?? null,
      until: until?.toISOString() ?? null,
      overdueMinutes: overdue,
    };
  }

  if (current) {
    return {
      ...base,
      state: "RESERVED",
      person: current.user,
      bookingId: current.id,
      since: current.startAt.toISOString(),
      until: current.endAt.toISOString(),
    };
  }

  const local = toLocal(now, env.timeZone);
  const opening = (await getOpening(room.id, [local.date])).get(local.date)!;
  const open = fitsIn({ start: local.minutes, end: local.minutes + 1 }, opening.windows);
  return { ...base, state: open ? "FREE" : "CLOSED", person: null, bookingId: null, since: null, until: null };
}
