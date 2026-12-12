import { describe, expect, it } from "vitest";
import { parseBookArgs, parseBookingId, parseDateToken, parseDuration, tokenize } from "@/lib/terminal/parse";

const TODAY = "2026-12-14"; // a Monday

describe("terminal parsing", () => {
  it("tokenizes with quotes", () => {
    expect(tokenize(`cancel 12 "plans changed"`)).toEqual(["cancel", "12", "plans changed"]);
  });

  it("parses dates", () => {
    expect(parseDateToken("today", TODAY)).toBe(TODAY);
    expect(parseDateToken("tomorrow", TODAY)).toBe("2026-12-15");
    expect(parseDateToken("tmr", TODAY)).toBe("2026-12-15");
    expect(parseDateToken("mon", TODAY)).toBe(TODAY);
    expect(parseDateToken("friday", TODAY)).toBe("2026-12-18");
    expect(parseDateToken("sun", TODAY)).toBe("2026-12-20");
    expect(parseDateToken("24/12", TODAY)).toBe("2026-12-24");
    expect(parseDateToken("02/01", TODAY)).toBe("2027-01-02"); // already passed → next year
    expect(parseDateToken("2026-12-31", TODAY)).toBe("2026-12-31");
    expect(parseDateToken("31/02", TODAY)).toBeNull();
    expect(parseDateToken("14:00", TODAY)).toBeNull();
    expect(parseDateToken("fr", TODAY)).toBeNull();
  });

  it("parses durations", () => {
    expect(parseDuration("30")).toBe(30);
    expect(parseDuration("45m")).toBe(45);
    expect(parseDuration("1h")).toBe(60);
    expect(parseDuration("1h30")).toBe(90);
    expect(parseDuration("0")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
  });

  it("parses book arguments", () => {
    expect(parseBookArgs(["14:00", "45m"], TODAY)).toEqual({ date: TODAY, startMin: 840, durationMin: 45 });
    expect(parseBookArgs(["tomorrow", "9:30", "1h"], TODAY)).toEqual({ date: "2026-12-15", startMin: 570, durationMin: 60 });
    expect(parseBookArgs(["fri", "14:00-14:45"], TODAY)).toEqual({ date: "2026-12-18", startMin: 840, durationMin: 45 });
    expect(parseBookArgs(["14:00"], TODAY)).toMatch(/How long/);
    expect(parseBookArgs(["noon", "30m"], TODAY)).toMatch(/not a time/);
    expect(parseBookArgs([], TODAY)).toMatch(/Missing time/);
  });

  it("parses booking ids", () => {
    expect(parseBookingId("#12")).toBe(12);
    expect(parseBookingId("12")).toBe(12);
    expect(parseBookingId("x")).toBeNull();
  });
});
