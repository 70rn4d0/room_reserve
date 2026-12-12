import { describe, expect, it } from "vitest";
import { addDays, daysBetween, formatDuration, formatMinutes, fromLocal, isValidDate, parseClock, toLocal, weekdayOf } from "@/lib/time";

// Africa/Lagos is UTC+1 all year with no rule changes, so these tests are stable
// whatever tz data Node ships with. Europe/Paris covers daylight saving time.
const TZ = "Africa/Lagos";

describe("time zones", () => {
  it("converts local wall time to UTC and back", () => {
    const utc = fromLocal("2026-12-14", 14 * 60, TZ);
    expect(utc.toISOString()).toBe("2026-12-14T13:00:00.000Z");
    expect(toLocal(utc, TZ)).toEqual({ date: "2026-12-14", minutes: 14 * 60, weekday: 1 });
  });

  it("handles local midnight crossing the UTC date", () => {
    const utc = fromLocal("2026-12-15", 0, TZ);
    expect(utc.toISOString()).toBe("2026-12-14T23:00:00.000Z");
    expect(toLocal(utc, TZ).date).toBe("2026-12-15");
  });

  it("follows daylight saving time", () => {
    expect(fromLocal("2026-01-15", 14 * 60, "Europe/Paris").toISOString()).toBe("2026-01-15T13:00:00.000Z"); // UTC+1
    expect(fromLocal("2026-07-15", 14 * 60, "Europe/Paris").toISOString()).toBe("2026-07-15T12:00:00.000Z"); // UTC+2
    // Day of the spring change (02:00 → 03:00): times after the jump are right.
    expect(fromLocal("2026-03-29", 10 * 60, "Europe/Paris").toISOString()).toBe("2026-03-29T08:00:00.000Z");
    expect(toLocal(new Date("2026-03-29T08:00:00Z"), "Europe/Paris").minutes).toBe(10 * 60);
  });
});

describe("date helpers", () => {
  it("adds days across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
  });

  it("knows weekdays", () => {
    expect(weekdayOf("2026-12-13")).toBe(0); // Sunday
    expect(weekdayOf("2026-12-18")).toBe(5); // Friday
  });

  it("validates dates", () => {
    expect(isValidDate("2026-02-29")).toBe(false);
    expect(isValidDate("2028-02-29")).toBe(true);
    expect(isValidDate("2026-1-1")).toBe(false);
  });
});

describe("formatting and parsing", () => {
  it("parses clock times", () => {
    expect(parseClock("14:30")).toBe(870);
    expect(parseClock("9")).toBe(540);
    expect(parseClock("9h30")).toBe(570);
    expect(parseClock("24:00")).toBe(1440);
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("14:75")).toBeNull();
    expect(parseClock("abc")).toBeNull();
  });

  it("formats minutes and durations", () => {
    expect(formatMinutes(545)).toBe("09:05");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(90)).toBe("1 h 30");
  });
});
