import { describe, expect, it } from "vitest";
import { currentSlotStart, earliestStart, freeIntervals, normalize, openingFor, startTimes, subtract, type DateException } from "@/lib/availability";

const H = (h: number, m = 0) => h * 60 + m;
const rules = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMin: H(9), endMin: H(18) }));

describe("interval maths", () => {
  it("merges overlapping and touching intervals", () => {
    expect(normalize([{ start: 60, end: 120 }, { start: 0, end: 60 }, { start: 200, end: 300 }, { start: 250, end: 260 }])).toEqual([
      { start: 0, end: 120 },
      { start: 200, end: 300 },
    ]);
  });

  it("subtracts holes", () => {
    expect(subtract([{ start: 0, end: 100 }], [{ start: 20, end: 30 }, { start: 90, end: 200 }])).toEqual([
      { start: 0, end: 20 },
      { start: 30, end: 90 },
    ]);
  });
});

describe("openingFor", () => {
  it("uses the weekly rule for the weekday", () => {
    expect(openingFor("2026-12-14", 1, rules, []).windows).toEqual([{ start: H(9), end: H(18) }]);
    expect(openingFor("2026-12-13", 0, rules, []).windows).toEqual([]);
  });

  it("closes the whole day for a full-day closure", () => {
    const ex: DateException[] = [{ date: "2026-12-14", type: "CLOSED", startMin: null, endMin: null, reason: "Exam day" }];
    const o = openingFor("2026-12-14", 1, rules, ex);
    expect(o.windows).toEqual([]);
    expect(o.closedReason).toBe("Exam day");
  });

  it("cuts partial closures and adds extra openings", () => {
    const ex: DateException[] = [
      { date: "2026-12-14", type: "CLOSED", startMin: H(12), endMin: H(14), reason: "Cleaning" },
      { date: "2026-12-14", type: "OPEN", startMin: H(18), endMin: H(20), reason: "Event" },
      { date: "2026-12-15", type: "CLOSED", startMin: null, endMin: null, reason: "Other day" },
    ];
    expect(openingFor("2026-12-14", 1, rules, ex).windows).toEqual([
      { start: H(9), end: H(12) },
      { start: H(14), end: H(20) },
    ]);
  });
});

describe("free slots", () => {
  const windows = [{ start: H(9), end: H(18) }];

  it("keeps the handover buffer before existing bookings", () => {
    // Booking 10:00–11:00 with a 5 min buffer → busy [10:00, 11:05)
    const free = freeIntervals(windows, [{ start: H(10), end: H(11, 5) }], 5, null);
    expect(free).toEqual([
      { start: H(9), end: H(9, 55) },
      { start: H(11, 5), end: H(18) },
    ]);
  });

  it("aligns start times to the slot grid", () => {
    const free = [{ start: H(11, 5), end: H(12) }];
    expect(startTimes(free, 30, 15)).toEqual([H(11, 15), H(11, 30)]);
  });

  it("offers the current slot only while there is time to pick up the key", () => {
    expect(earliestStart(H(14), 15, 15, 10)).toBe(H(14));
    expect(earliestStart(H(14, 5), 15, 15, 10)).toBe(H(14));
    expect(earliestStart(H(14, 6), 15, 15, 10)).toBe(H(14, 15));
    expect(earliestStart(H(14, 12), 15, 30, 10)).toBe(H(14));
  });

  it("does not offer past times today, but allows the current slot", () => {
    expect(currentSlotStart(H(14, 7), 15)).toBe(H(14));
    const free = freeIntervals(windows, [], 5, H(14));
    expect(free).toEqual([{ start: H(14), end: H(18) }]);
  });
});
