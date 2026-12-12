// Time-zone helpers. All timestamps are stored in UTC; the school works in
// local wall-clock time (APP_TIMEZONE, default Africa/Casablanca). These helpers
// convert between the two without depending on the server's own time zone.

export const DEFAULT_TIMEZONE = "Africa/Casablanca";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** A wall-clock moment in the school's time zone. */
export type LocalParts = {
  date: string; // YYYY-MM-DD
  minutes: number; // minutes since local midnight
  weekday: number; // 0 = Sunday
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

function wallClock(utc: Date, timeZone: string) {
  const parts = Object.fromEntries(
    partsFormatter(timeZone)
      .formatToParts(utc)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  return parts;
}

/** Offset of the time zone from UTC at the given instant, in milliseconds. */
function offsetMs(utc: Date, timeZone: string): number {
  const p = wallClock(utc, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utc.getTime() / 1000) * 1000;
}

export function toLocal(utc: Date, timeZone: string): LocalParts {
  const p = wallClock(utc, timeZone);
  const date = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  return { date, minutes: p.hour * 60 + p.minute, weekday: weekdayOf(date) };
}

/** Converts a local date + minutes-since-midnight to the matching UTC instant. */
export function fromLocal(date: string, minutes: number, timeZone: string): Date {
  const [y, m, d] = parseDate(date);
  const naive = Date.UTC(y, m - 1, d, 0, minutes);
  // Two passes handle instants close to a DST change.
  let utc = naive - offsetMs(new Date(naive), timeZone);
  utc = naive - offsetMs(new Date(utc), timeZone);
  return new Date(utc);
}

export function weekdayOf(date: string): number {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parseDate(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parseDate(a);
  const [by, bm, bd] = parseDate(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = parseDate(date);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function parseDate(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y, m, d];
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 870 → "14:30" */
export function formatMinutes(minutes: number): string {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** "14:30" → 870, or null when invalid. Also accepts "9", "9:5" is rejected. */
export function parseClock(text: string): number | null {
  const m = /^(\d{1,2})(?::|h)?(\d{2})?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

/** 45 → "45 min", 60 → "1 h", 90 → "1 h 30" */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${pad2(m)}`;
}

/** "2026-12-11" → "Fri 11 Dec" */
export function formatDateShort(date: string): string {
  const [, m, d] = parseDate(date);
  return `${WEEKDAYS_SHORT[weekdayOf(date)]} ${d} ${MONTHS_SHORT[m - 1]}`;
}

/** Human label relative to today: "Today", "Tomorrow", or "Fri 11 Dec". */
export function formatDateRelative(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return formatDateShort(date);
}

export function formatTime(utc: Date, timeZone: string): string {
  return formatMinutes(toLocal(utc, timeZone).minutes);
}
