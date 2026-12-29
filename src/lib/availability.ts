// Pure availability maths, shared by the server (validation) and the booking
// page (rendering free slots). Everything here works in local minutes of a
// single local date; no database, no clock.

export type Interval = { start: number; end: number }; // [start, end) in minutes

export type WeeklyRule = { weekday: number; startMin: number; endMin: number };

export type DateException = {
  date: string;
  type: "CLOSED" | "OPEN";
  startMin: number | null;
  endMin: number | null;
  reason: string;
};

/** Sorts and merges overlapping or touching intervals. */
export function normalize(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

/** a minus b */
export function subtract(a: Interval[], b: Interval[]): Interval[] {
  let result = normalize(a);
  for (const cut of normalize(b)) {
    const next: Interval[] = [];
    for (const i of result) {
      if (cut.end <= i.start || cut.start >= i.end) {
        next.push(i);
        continue;
      }
      if (cut.start > i.start) next.push({ start: i.start, end: cut.start });
      if (cut.end < i.end) next.push({ start: cut.end, end: i.end });
    }
    result = next;
  }
  return result;
}

export type DayOpening = {
  windows: Interval[];
  /** Set when the whole day is closed by an exception. */
  closedReason: string | null;
  /** Partial closures, for display. */
  closures: { interval: Interval; reason: string }[];
};

/** Opening windows of a date: weekly rules, minus closures, plus extra openings. */
export function openingFor(date: string, weekday: number, rules: WeeklyRule[], exceptions: DateException[]): DayOpening {
  const forDay = exceptions.filter((e) => e.date === date);
  const fullClosure = forDay.find((e) => e.type === "CLOSED" && (e.startMin === null || e.endMin === null));
  const closures = forDay
    .filter((e) => e.type === "CLOSED" && e.startMin !== null && e.endMin !== null)
    .map((e) => ({ interval: { start: e.startMin!, end: e.endMin! }, reason: e.reason }));
  const openings = forDay
    .filter((e) => e.type === "OPEN" && e.startMin !== null && e.endMin !== null)
    .map((e) => ({ start: e.startMin!, end: e.endMin! }));

  if (fullClosure) return { windows: [], closedReason: fullClosure.reason, closures: [] };

  const weekly = rules.filter((r) => r.weekday === weekday).map((r) => ({ start: r.startMin, end: r.endMin }));
  const windows = subtract(
    normalize([...weekly, ...openings]),
    closures.map((c) => c.interval),
  );
  return { windows, closedReason: null, closures };
}

/**
 * Time ranges where a new booking may lie.
 * `busy` are existing bookings as [start, bufferEnd). A new booking [s, e)
 * needs e + buffer <= other.start, so each busy range is widened on the left
 * by the buffer.
 */
export function freeIntervals(windows: Interval[], busy: Interval[], bufferMinutes: number, notBefore: number | null): Interval[] {
  const widened = busy.map((b) => ({ start: b.start - bufferMinutes, end: b.end }));
  let free = subtract(windows, widened);
  if (notBefore !== null) free = subtract(free, [{ start: -Infinity, end: notBefore }]);
  return free;
}

/** Earliest allowed start today: the current slot, so "book now" works. */
export function currentSlotStart(nowMinutes: number, slotMinutes: number): number {
  return Math.floor(nowMinutes / slotMinutes) * slotMinutes;
}

/**
 * Earliest start today for a booking of `duration`: the current slot while enough of
 * it is left to pick up the key (`graceMinutes`), otherwise the next slot.
 */
export function earliestStart(nowMinutes: number, slotMinutes: number, duration: number, graceMinutes: number): number {
  const current = currentSlotStart(nowMinutes, slotMinutes);
  return current === nowMinutes || current + duration - nowMinutes >= graceMinutes ? current : current + slotMinutes;
}

/** Start times (aligned to the slot grid) where a booking of `duration` fits. */
export function startTimes(free: Interval[], duration: number, slotMinutes: number): number[] {
  const out: number[] = [];
  for (const f of free) {
    const first = Math.ceil(f.start / slotMinutes) * slotMinutes;
    for (let s = first; s + duration <= f.end; s += slotMinutes) out.push(s);
  }
  return out;
}

export function fitsIn(interval: Interval, within: Interval[]): boolean {
  return within.some((w) => interval.start >= w.start && interval.end <= w.end);
}
