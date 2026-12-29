// Pure booking-rule validation. The server always calls this before writing;
// the database exclusion constraint is the final guard against double booking.

import { currentSlotStart, earliestStart, fitsIn, freeIntervals, type Interval } from "@/lib/availability";
import type { BookingSettings } from "@/lib/settings-defaults";
import { daysBetween, formatDuration, formatMinutes, type LocalParts } from "@/lib/time";

export type BookingRequest = {
  date: string;
  startMin: number;
  durationMin: number;
};

export type BookingContext = {
  now: LocalParts;
  settings: BookingSettings;
  windows: Interval[];
  closedReason: string | null;
  /** Other active bookings that day as [start, bufferEnd) local minutes. */
  busy: Interval[];
  /** Minutes the student already booked that local day (not cancelled). */
  userMinutesThatDay: number;
  /** Student's bookings that have not ended yet. */
  userUpcomingCount: number;
};

/** Returns a user-facing reason why the booking is not allowed, or null. */
export function checkBooking(req: BookingRequest, ctx: BookingContext): string | null {
  const { settings: s, now } = ctx;
  const end = req.startMin + req.durationMin;

  if (req.startMin < 0 || end > 24 * 60) return "That time is not valid.";
  if (req.startMin % s.slotMinutes !== 0 || req.durationMin % s.slotMinutes !== 0) {
    return `Times must be in steps of ${s.slotMinutes} minutes (e.g. 14:00, 14:${String(s.slotMinutes).padStart(2, "0")}).`;
  }
  if (req.durationMin < s.minDurationMinutes) return `A booking must last at least ${formatDuration(s.minDurationMinutes)}.`;
  if (req.durationMin > s.maxDurationMinutes) return `A booking can last at most ${formatDuration(s.maxDurationMinutes)}.`;

  const dayOffset = daysBetween(now.date, req.date);
  if (dayOffset < 0) return "That date is in the past.";
  if (dayOffset > s.bookingHorizonDays) {
    return s.bookingHorizonDays === 0
      ? "You can only book for today."
      : `You can book at most ${s.bookingHorizonDays} day${s.bookingHorizonDays > 1 ? "s" : ""} ahead.`;
  }
  if (dayOffset === 0 && req.startMin < currentSlotStart(now.minutes, s.slotMinutes)) return "That time has already passed.";
  if (dayOffset === 0 && req.startMin < earliestStart(now.minutes, s.slotMinutes, req.durationMin, s.pickupGraceMinutes)) {
    return "Too little of that slot is left to pick up the key. Book longer or choose the next slot.";
  }

  if (ctx.closedReason) return `The room is closed that day: ${ctx.closedReason}.`;
  const interval = { start: req.startMin, end };
  if (!fitsIn(interval, ctx.windows)) return "The room is not open at that time. Check the opening hours.";

  if (!fitsIn(interval, freeIntervals(ctx.windows, ctx.busy, s.bufferMinutes, null))) {
    return `${formatMinutes(req.startMin)}–${formatMinutes(end)} overlaps another booking.`;
  }

  if (ctx.userUpcomingCount >= s.maxUpcomingBookings) {
    return `You already have ${ctx.userUpcomingCount} upcoming booking${ctx.userUpcomingCount > 1 ? "s" : ""} (limit ${s.maxUpcomingBookings}). Cancel one or wait until it ends.`;
  }
  if (ctx.userMinutesThatDay + req.durationMin > s.maxMinutesPerDay) {
    const left = Math.max(0, s.maxMinutesPerDay - ctx.userMinutesThatDay);
    return left === 0
      ? `You reached the daily limit of ${formatDuration(s.maxMinutesPerDay)} for that day.`
      : `Daily limit is ${formatDuration(s.maxMinutesPerDay)}; you have ${formatDuration(left)} left that day.`;
  }
  return null;
}
