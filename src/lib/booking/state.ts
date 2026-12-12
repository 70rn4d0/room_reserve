// The booking state machine (IDEA.md §5.3). Every status change goes through
// assertTransition; never set Booking.status anywhere else without it.

import { DomainError } from "@/lib/errors";
import type { BookingStatus } from "@/generated/prisma/enums";

const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  CONFIRMED: ["ACTIVE", "CANCELLED", "NO_SHOW"],
  ACTIVE: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

const WHY: Partial<Record<BookingStatus, string>> = {
  ACTIVE: "The key is already out for this booking. Unlock (return) the key first.",
  COMPLETED: "This booking is already finished.",
  CANCELLED: "This booking was cancelled.",
  NO_SHOW: "This booking was marked as a no-show.",
};

export function assertTransition(from: BookingStatus, to: BookingStatus): void {
  if (!canTransition(from, to)) throw new DomainError(WHY[from] ?? `Cannot change a ${from.toLowerCase()} booking.`, "BAD_TRANSITION");
}

/** Bookings that hold their time slot (mirrors the DB exclusion constraint). */
export const LIVE_STATUSES: BookingStatus[] = ["CONFIRMED", "ACTIVE"];
