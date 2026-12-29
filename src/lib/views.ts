import "server-only";
// Turns database rows into small, display-ready objects for client components.

import type { BookingView } from "@/components/booking-card";
import type { TimelineBooking } from "@/components/day-timeline";
import { env } from "@/lib/env";
import { dayBounds, minutesInDay } from "@/lib/rooms";
import { formatDateRelative, formatDuration, formatTime, toLocal } from "@/lib/time";

type BookingRow = { id: number; startAt: Date; endAt: Date; status: string; userId: string; user: { login: string } };

export function toBookingView(b: Omit<BookingRow, "userId" | "user">, now: Date): BookingView {
  const tz = env.timeZone;
  const today = toLocal(now, tz).date;
  return {
    id: b.id,
    dateLabel: formatDateRelative(toLocal(b.startAt, tz).date, today),
    start: formatTime(b.startAt, tz),
    end: formatTime(b.endAt, tz),
    duration: formatDuration(Math.round((b.endAt.getTime() - b.startAt.getTime()) / 60_000)),
    status: b.status,
    overdue: b.status === "ACTIVE" && now > b.endAt,
    canCancel: b.status === "CONFIRMED" && b.startAt > now,
    startsInMinutes: Math.round((b.startAt.getTime() - now.getTime()) / 60_000),
  };
}

export function toTimeline(rows: BookingRow[], date: string, viewerId: string): TimelineBooking[] {
  const { start } = dayBounds(date, env.timeZone);
  return rows
    .filter((b) => b.status === "CONFIRMED" || b.status === "ACTIVE" || b.status === "COMPLETED")
    .map((b) => ({
      id: b.id,
      start: minutesInDay(b.startAt, start),
      end: minutesInDay(b.endAt, start),
      login: b.user.login,
      status: b.status,
      mine: b.userId === viewerId,
    }));
}
