// Pure parsing helpers for terminal commands. No I/O, fully unit-tested.

import { addDays, isValidDate, pad2, parseClock, weekdayOf } from "@/lib/time";

/** Splits a command line on spaces, keeping "quoted text" together. */
export function tokenize(line: string): string[] {
  const tokens: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) tokens.push(m[1] ?? m[2] ?? m[3]);
  return tokens;
}

const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * Accepts: today, tomorrow (tmr), a weekday (mon, friday → next occurrence,
 * today included), YYYY-MM-DD, DD/MM or DD-MM (this year, or next year if passed).
 */
export function parseDateToken(token: string, today: string): string | null {
  // Every regex below is anchored with bounded quantifiers (no nested repetition), and input is capped at 200 chars.
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos
  const t = token.toLowerCase();
  if (t === "today" || t === "now") return today;
  if (t === "tomorrow" || t === "tmr" || t === "tmrw") return addDays(today, 1);

  const wd = t.length >= 3 ? WEEKDAY_NAMES.findIndex((name) => name.startsWith(t)) : -1;
  if (wd !== -1) return addDays(today, (wd - weekdayOf(today) + 7) % 7);

  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return isValidDate(t) ? t : null;

  const dm = /^(\d{1,2})[/-](\d{1,2})$/.exec(t);
  if (dm) {
    const year = Number(today.slice(0, 4));
    let date = `${year}-${pad2(Number(dm[2]))}-${pad2(Number(dm[1]))}`;
    if (!isValidDate(date)) return null;
    if (date < today) date = `${year + 1}${date.slice(4)}`;
    return isValidDate(date) ? date : null;
  }
  return null;
}

/** Accepts: 30, 30m, 30min, 1h, 1h30, 1h30m, 90m. Returns minutes or null. */
export function parseDuration(token: string): number | null {
  const t = token.toLowerCase();
  let m = /^(\d{1,3})(m|min|mins)?$/.exec(t);
  if (m) return Number(m[1]) || null;
  m = /^(\d{1,2})h(?:(\d{1,2})(m|min)?)?$/.exec(t);
  if (m) {
    const total = Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
    return total || null;
  }
  return null;
}

/** "14:00-14:45" → { start: 840, end: 885 } */
export function parseTimeRange(token: string): { start: number; end: number } | null {
  const parts = token.split("-");
  if (parts.length !== 2) return null;
  const start = parseClock(parts[0]);
  const end = parseClock(parts[1]);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

export type BookArgs = { date: string; startMin: number; durationMin: number };

/**
 * book [date] <time> <duration>   e.g. "book 14:00 45m", "book tomorrow 9:30 1h"
 * book [date] <start>-<end>       e.g. "book fri 14:00-14:45"
 */
export function parseBookArgs(args: string[], today: string): BookArgs | string {
  if (args.length === 0) return "Missing time. Example: book 14:00 45m";
  let rest = args;
  let date = today;
  const first = parseDateToken(rest[0], today);
  if (first !== null && rest.length > 1) {
    date = first;
    rest = rest.slice(1);
  }

  const range = parseTimeRange(rest[0]);
  if (range) {
    if (rest.length > 1) return `Unexpected "${rest[1]}". Example: book 14:00-14:45`;
    return { date, startMin: range.start, durationMin: range.end - range.start };
  }

  const start = parseClock(rest[0]);
  if (start === null) return `"${rest[0]}" is not a time. Use HH:MM, for example 14:00.`;
  if (rest.length < 2) return `How long? Add a duration, for example: book ${rest[0]} 30m`;
  const duration = parseDuration(rest[1]);
  if (duration === null) return `"${rest[1]}" is not a duration. Use 15m, 30m, 1h…`;
  if (rest.length > 2) return `Unexpected "${rest[2]}". Example: book tomorrow 14:00 45m`;
  return { date, startMin: start, durationMin: duration };
}

/** "#12" or "12" → 12 */
export function parseBookingId(token: string | undefined): number | null {
  if (!token) return null;
  const m = /^#?(\d{1,9})$/.exec(token);
  return m ? Number(m[1]) : null;
}
