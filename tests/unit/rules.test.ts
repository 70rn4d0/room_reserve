import { describe, expect, it } from "vitest";
import { checkBooking, type BookingContext } from "@/lib/booking/rules";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";

const H = (h: number, m = 0) => h * 60 + m;

function ctx(over: Partial<BookingContext> = {}): BookingContext {
  return {
    now: { date: "2026-12-14", minutes: H(8), weekday: 1 },
    settings: DEFAULT_SETTINGS,
    windows: [{ start: H(9), end: H(18) }],
    closedReason: null,
    busy: [],
    userMinutesThatDay: 0,
    userUpcomingCount: 0,
    ...over,
  };
}
const req = (startMin: number, durationMin: number, date = "2026-12-14") => ({ date, startMin, durationMin });

describe("checkBooking", () => {
  it("accepts a normal booking", () => {
    expect(checkBooking(req(H(14), 45), ctx())).toBeNull();
  });

  it("enforces the slot grid and duration limits", () => {
    expect(checkBooking(req(H(14, 10), 30), ctx())).toMatch(/steps of 15/);
    expect(checkBooking(req(H(14), 75), ctx())).toMatch(/at most 1 h/);
    expect(checkBooking(req(H(14), 0), ctx())).toMatch(/at least/);
  });

  it("rejects the past and beyond the horizon", () => {
    expect(checkBooking(req(H(10), 30, "2026-12-13"), ctx())).toMatch(/past/);
    expect(checkBooking(req(H(10), 30, "2026-12-22"), ctx())).toMatch(/7 days ahead/);
    expect(checkBooking(req(H(10), 30, "2026-12-21"), ctx())).toBeNull();
    const at1407 = ctx({ now: { date: "2026-12-14", minutes: H(14, 7), weekday: 1 } });
    expect(checkBooking(req(H(13, 45), 30), at1407)).toMatch(/already passed/);
    expect(checkBooking(req(H(14), 30), at1407)).toBeNull(); // current slot is allowed
  });

  it("refuses a slot that already started when too little is left to pick up the key", () => {
    const now = (m: number) => ctx({ now: { date: "2026-12-14", minutes: H(14, m), weekday: 1 } });
    expect(checkBooking(req(H(14), 15), now(0))).toBeNull();
    expect(checkBooking(req(H(14), 15), now(5))).toBeNull(); // exactly the 10 min grace left
    expect(checkBooking(req(H(14), 15), now(6))).toMatch(/Too little/);
    expect(checkBooking(req(H(14), 30), now(12))).toBeNull();
    // A grace period longer than the booking never blocks a slot that starts now or later.
    const longGrace = { settings: { ...DEFAULT_SETTINGS, pickupGraceMinutes: 120 } };
    expect(checkBooking(req(H(14), 30), { ...now(0), ...longGrace })).toBeNull();
    expect(checkBooking(req(H(14, 15), 30), { ...now(6), ...longGrace })).toBeNull();
  });

  it("must fit in opening hours and the booking must end before closing", () => {
    expect(checkBooking(req(H(8, 30), 30), ctx())).toMatch(/not open/);
    expect(checkBooking(req(H(17, 30), 60), ctx())).toMatch(/not open/);
    expect(checkBooking(req(H(10), 30), ctx({ windows: [], closedReason: "Holiday" }))).toMatch(/closed that day: Holiday/);
  });

  it("refuses overlaps, including the handover buffer", () => {
    const busy = [{ start: H(14), end: H(15, 5) }]; // 14:00–15:00 + 5 min buffer
    expect(checkBooking(req(H(14, 30), 30), ctx({ busy }))).toMatch(/overlaps/);
    expect(checkBooking(req(H(15), 30), ctx({ busy }))).toMatch(/overlaps/); // inside the buffer
    expect(checkBooking(req(H(13, 30), 30), ctx({ busy }))).toMatch(/overlaps/); // its own buffer hits 14:00
    expect(checkBooking(req(H(13, 15), 30), ctx({ busy }))).toBeNull();
    expect(checkBooking(req(H(15, 15), 30), ctx({ busy }))).toBeNull();
  });

  it("enforces per-student limits", () => {
    expect(checkBooking(req(H(14), 30), ctx({ userUpcomingCount: 2 }))).toMatch(/limit 2/);
    expect(checkBooking(req(H(14), 45), ctx({ userMinutesThatDay: 30 }))).toMatch(/30 min left/);
    expect(checkBooking(req(H(14), 15), ctx({ userMinutesThatDay: 60 }))).toMatch(/reached the daily limit/);
  });
});
