// Booking rules, configurable by admins. Defaults live here and nowhere else;
// never hard-code these numbers in components (see CLAUDE.md).

export type BookingSettings = {
  /** Calendar granularity; starts and durations are multiples of this. */
  slotMinutes: number;
  minDurationMinutes: number;
  /** The "limit time" of a single booking. */
  maxDurationMinutes: number;
  /** Total booked minutes per student per local day. */
  maxMinutesPerDay: number;
  /** Bookings that have not ended yet, per student. */
  maxUpcomingBookings: number;
  /** How many days ahead a student can book (0 = today only). */
  bookingHorizonDays: number;
  /** Gap kept free after each booking to hand the key back. */
  bufferMinutes: number;
  /** How early before the start the Bocal can hand over the key. */
  pickupEarlyMinutes: number;
  /** After start + this, a booking whose key was never picked up becomes a no-show and the slot is freed. */
  pickupGraceMinutes: number;
  /** A key returned later than end + this gives a strike. */
  lateToleranceMinutes: number;
  /** Days of suspension right after a no-show (0 = strike only). */
  noShowSuspensionDays: number;
  /** Days of suspension right after a late key return (0 = strike only). */
  lateReturnSuspensionDays: number;
  /** Active strikes that trigger a suspension (0 = never suspend). */
  strikesToSuspend: number;
  /** Days of suspension when the strike limit is reached. */
  suspensionDays: number;
  strikeExpiryDays: number;
};

export const DEFAULT_SETTINGS: BookingSettings = {
  slotMinutes: 15,
  minDurationMinutes: 15,
  maxDurationMinutes: 60,
  maxMinutesPerDay: 60,
  maxUpcomingBookings: 2,
  bookingHorizonDays: 7,
  bufferMinutes: 5,
  pickupEarlyMinutes: 10,
  pickupGraceMinutes: 10,
  lateToleranceMinutes: 5,
  noShowSuspensionDays: 30,
  lateReturnSuspensionDays: 30,
  strikesToSuspend: 3,
  suspensionDays: 30,
  strikeExpiryDays: 30,
};

/** Longest suspension, automatic or by hand. */
export const MAX_SUSPENSION_DAYS = 365;

export type SettingGroup = "booking" | "fairness";

export const SETTING_LIMITS: Record<keyof BookingSettings, { min: number; max: number; label: string; help: string; group?: SettingGroup }> = {
  slotMinutes: { min: 5, max: 60, label: "Slot size (min)", help: "Bookings start and last in steps of this size." },
  minDurationMinutes: { min: 5, max: 240, label: "Minimum booking (min)", help: "Shortest booking a student can make." },
  maxDurationMinutes: { min: 5, max: 480, label: "Maximum booking (min)", help: "Longest single booking." },
  maxMinutesPerDay: { min: 5, max: 1440, label: "Daily limit per student (min)", help: "Total minutes one student can book per day." },
  maxUpcomingBookings: { min: 1, max: 20, label: "Upcoming bookings per student", help: "How many future bookings a student can hold at once." },
  bookingHorizonDays: { min: 0, max: 60, label: "Booking horizon (days)", help: "How many days ahead students can book." },
  bufferMinutes: { min: 0, max: 60, label: "Handover buffer (min)", help: "Free gap after each booking to return the key." },
  pickupEarlyMinutes: { min: 0, max: 60, label: "Early pickup (min)", help: "How early the Bocal can hand over the key." },
  pickupGraceMinutes: { min: 5, max: 120, label: "Pickup grace (min)", help: "Key not picked up this long after the start: no-show, slot freed.", group: "fairness" },
  lateToleranceMinutes: { min: 0, max: 60, label: "Late return tolerance (min)", help: "Returning the key later than this is a late return.", group: "fairness" },
  noShowSuspensionDays: {
    min: 0,
    max: MAX_SUSPENSION_DAYS,
    label: "Suspension after a no-show (days)",
    help: "Booked but never picked up the key: no booking for this long (0 = strike only).",
    group: "fairness",
  },
  lateReturnSuspensionDays: {
    min: 0,
    max: MAX_SUSPENSION_DAYS,
    label: "Suspension after a late return (days)",
    help: "Key returned after the tolerance: no booking for this long (0 = strike only).",
    group: "fairness",
  },
  strikesToSuspend: { min: 0, max: 10, label: "Strikes before suspension", help: "Active strikes that suspend booking access (0 = never).", group: "fairness" },
  suspensionDays: { min: 1, max: MAX_SUSPENSION_DAYS, label: "Suspension at the strike limit (days)", help: "How long the strike limit blocks booking.", group: "fairness" },
  strikeExpiryDays: { min: 1, max: 365, label: "Strike expiry (days)", help: "Strikes stop counting after this many days.", group: "fairness" },
};
