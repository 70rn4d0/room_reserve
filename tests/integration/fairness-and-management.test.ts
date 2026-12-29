// Strikes, automatic no-shows, suspensions, user management and the audit trail.
// Runs against the real Postgres test database (docker compose up -d db).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { syncConfiguredRoles, upsertFtUser } from "@/lib/auth/users";
import { createBooking } from "@/lib/booking/service";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { findLockableBooking, lockKey, unlockKey } from "@/lib/key/service";
import { runMaintenance } from "@/lib/maintenance";
import { addManualStrike, getUserDetail, liftSuspension, removeStrike, setRole, suspendUser } from "@/lib/management";
import { getSettings, updateSettings } from "@/lib/settings";
import { runCommand } from "@/lib/terminal/commands";
import { at, DAY, H, makeUser, resetDatabase } from "../support/db";

beforeEach(resetDatabase);
afterAll(async () => {
  await db.$disconnect();
});

const text = (r: { lines: { text: string }[][] }) => r.lines.map((l) => l.map((s) => s.text).join("")).join("\n");
const strikesOf = (userId: string) => db.strike.findMany({ where: { userId } });
const suspendedUntil = async (userId: string) => (await db.user.findUniqueOrThrow({ where: { id: userId } })).suspendedUntil?.toISOString() ?? null;
const plusDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000).toISOString();

describe("automatic no-show", () => {
  it("releases the slot after the grace period and gives exactly one strike, however often it runs", async () => {
    const alice = await makeUser("alice");
    const b = await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));

    expect((await runMaintenance(at(10, 9))).noShows).toBe(0); // still inside the 10 min grace
    expect((await runMaintenance(at(10, 10))).noShows).toBe(1);
    expect((await runMaintenance(at(10, 11))).noShows).toBe(0); // idempotent
    await Promise.all([runMaintenance(at(10, 12)), runMaintenance(at(10, 12))]); // two servers at once

    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("NO_SHOW");
    const strikes = await strikesOf(alice.id);
    expect(strikes).toHaveLength(1);
    expect(strikes[0]).toMatchObject({ reason: "NO_SHOW", bookingId: b.id, createdById: null });
    expect(await suspendedUntil(alice.id)).toBe(plusDays(at(10, 10), 30));
    expect(await db.auditEvent.count({ where: { action: "SUSPENDED", targetId: alice.id } })).toBe(1);

    // The freed time can be booked again by someone else.
    const bob = await makeUser("bob");
    await expect(createBooking(bob, { date: DAY, startMin: H(10, 15), durationMin: 15 }, at(10, 12))).resolves.toBeTruthy();
  });

  it("a slot booked after it started gets the full grace period from the moment it was booked", async () => {
    const alice = await makeUser("alice");
    await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(10, 12));
    expect((await runMaintenance(at(10, 13))).noShows).toBe(0);
    expect((await runMaintenance(at(10, 21))).noShows).toBe(0);
    expect((await runMaintenance(at(10, 22))).noShows).toBe(1);
  });

  it("never both hands over the key and marks a no-show (race with the Bocal)", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    await Promise.allSettled([lockKey(staff, b.id, at(10, 12)), runMaintenance(at(10, 12))]);

    const [booking, key, strikes] = await Promise.all([db.booking.findUniqueOrThrow({ where: { id: b.id } }), db.roomKey.findFirstOrThrow(), strikesOf(alice.id)]);
    if (booking.status === "ACTIVE") {
      expect(key.status).toBe("WITH_STUDENT");
      expect(strikes).toHaveLength(0);
    } else {
      expect(booking.status).toBe("NO_SHOW");
      expect(key.status).toBe("AT_BOCAL");
      expect(strikes).toHaveLength(1);
    }
  });
});

describe("strikes and suspension", () => {
  it("with no-show suspension off, suspends at the strike limit (3 no-shows), releases reserved bookings, and blocks new ones", async () => {
    const [alice, admin] = await Promise.all([makeUser("alice"), makeUser("boss", "ADMIN")]);
    await updateSettings(admin, { noShowSuspensionDays: 0 });
    for (const date of ["2026-12-14", "2026-12-15"]) {
      await createBooking(alice, { date, startMin: H(10), durationMin: 30 }, at(8, 0, date));
      await runMaintenance(at(10, 10, date));
    }
    await createBooking(alice, { date: "2026-12-16", startMin: H(10), durationMin: 30 }, at(8, 0, "2026-12-16"));
    const later = await createBooking(alice, { date: "2026-12-17", startMin: H(10), durationMin: 30 }, at(8, 0, "2026-12-16"));

    const result = await runMaintenance(at(10, 10, "2026-12-16"));
    expect(result).toMatchObject({ noShows: 1, suspensions: 1 });

    const user = await db.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect(user.suspendedUntil?.toISOString()).toBe(plusDays(at(10, 10, "2026-12-16"), 30));
    expect((await db.booking.findUniqueOrThrow({ where: { id: later.id } })).status).toBe("CANCELLED");
    await expect(createBooking(alice, { date: "2026-12-18", startMin: H(10), durationMin: 30 }, at(11, 0, "2026-12-16"))).rejects.toThrow(/suspended/);
    expect(await db.auditEvent.count({ where: { action: "SUSPENDED", targetId: alice.id, actorId: null } })).toBe(1);
  });

  it("gives a strike for a late key return, but not within the tolerance", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const first = await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    await lockKey(staff, first.id, at(10));
    expect((await unlockKey(staff, at(10, 34))).strike).toBe(false); // 4 min late, tolerance 5

    const second = await createBooking(alice, { date: DAY, startMin: H(11), durationMin: 30 }, at(8));
    await lockKey(staff, second.id, at(11));
    const r = await unlockKey(staff, at(11, 36)); // 6 min late
    expect(r).toMatchObject({ lateMinutes: 6, strike: true });
    expect(r.suspendedUntil?.toISOString()).toBe(plusDays(at(11, 36), 30));
    expect(await strikesOf(alice.id)).toMatchObject([{ reason: "LATE_RETURN", bookingId: second.id }]);
  });

  it("removing a strike keeps it in the history, marked with who and why", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    await addManualStrike(staff, "alice", "left the room messy", at(9));
    const [strike] = await strikesOf(alice.id);
    await removeStrike(staff, strike.id, "valid excuse", at(9, 5));
    await expect(removeStrike(staff, strike.id, "again", at(9, 6))).rejects.toThrow(/already removed/);

    const detail = await getUserDetail("alice", at(9, 10));
    expect(detail.activeStrikes).toBe(0);
    expect(detail.strikes[0]).toMatchObject({ removedById: staff.id, removedNote: "valid excuse" });
    expect(await db.auditEvent.findMany({ where: { targetId: alice.id }, orderBy: { id: "asc" }, select: { action: true } })).toEqual([
      { action: "STRIKE_ADDED" },
      { action: "STRIKE_REMOVED" },
    ]);
  });

  it("strikes stop counting once they expire", async () => {
    const [, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    await addManualStrike(staff, "alice", "late", at(9));
    expect((await getUserDetail("alice", at(9, 0, "2027-01-12"))).activeStrikes).toBe(1); // day 29
    expect((await getUserDetail("alice", at(9, 1, "2027-01-13"))).activeStrikes).toBe(0); // day 30
  });
});

describe("automatic suspension (no-show, late return)", () => {
  it("a no-show blocks booking for 30 days by default, on the web and in the terminal, then lets the student book again", async () => {
    const alice = await makeUser("alice");
    await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    const tomorrow = await createBooking(alice, { date: "2026-12-15", startMin: H(10), durationMin: 30 }, at(8));
    expect(await runMaintenance(at(10, 10))).toMatchObject({ noShows: 1, suspensions: 1 });

    const until = plusDays(at(10, 10), 30);
    expect(await suspendedUntil(alice.id)).toBe(until);
    // Their other reserved booking is released for others.
    expect(await db.booking.findUniqueOrThrow({ where: { id: tomorrow.id } })).toMatchObject({ status: "CANCELLED", cancelReason: "Booking access suspended" });

    const suspended = { ...alice, suspendedUntil: new Date(until) };
    await expect(createBooking(suspended, { date: "2026-12-16", startMin: H(14), durationMin: 30 }, at(11))).rejects.toMatchObject({ code: "SUSPENDED" });
    expect(text(await runCommand(suspended, "book 2026-12-16 14:00 30m", at(11)))).toMatch(/suspended until/);
    expect(text(await runCommand(suspended, "whoami", at(11)))).toMatch(/Booking suspended until/);
    // Still blocked one minute before the end, free again after it.
    await expect(createBooking(suspended, { date: "2027-01-13", startMin: H(14), durationMin: 30 }, at(10, 9, "2027-01-13"))).rejects.toThrow(/suspended/);
    await expect(createBooking(suspended, { date: "2027-01-13", startMin: H(14), durationMin: 30 }, at(10, 11, "2027-01-13"))).resolves.toBeTruthy();
  });

  it("admins set the length per offence, or turn it off (strike only)", async () => {
    const [alice, bob, staff, admin] = await Promise.all([makeUser("alice"), makeUser("bob"), makeUser("bocal", "STAFF"), makeUser("boss", "ADMIN")]);
    await expect(updateSettings(admin, { noShowSuspensionDays: 400 })).rejects.toThrow(/between 0 and 365/);
    await expect(updateSettings(staff, { noShowSuspensionDays: 1 })).rejects.toThrow(/Only admins/);
    await updateSettings(admin, { noShowSuspensionDays: 7, lateReturnSuspensionDays: 0 });

    await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    await runMaintenance(at(10, 10));
    expect(await suspendedUntil(alice.id)).toBe(plusDays(at(10, 10), 7));

    const b = await createBooking(bob, { date: DAY, startMin: H(11), durationMin: 30 }, at(8));
    await lockKey(staff, b.id, at(11));
    expect(await unlockKey(staff, at(12))).toMatchObject({ lateMinutes: 30, strike: true, suspendedUntil: null });
    expect(await suspendedUntil(bob.id)).toBeNull();
    expect(await strikesOf(bob.id)).toMatchObject([{ reason: "LATE_RETURN" }]);
  });

  it("staff marking a no-show by hand suspends the same way, and only once", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    expect(text(await runCommand(staff, `noshow ${b.id}`, at(10, 5)))).toMatch(/Suspended: no booking until/);
    expect(await suspendedUntil(alice.id)).toBe(plusDays(at(10, 5), 30));
    await runMaintenance(at(10, 30));
    expect(await strikesOf(alice.id)).toHaveLength(1);
    expect(await db.auditEvent.count({ where: { action: "SUSPENDED", targetId: alice.id } })).toBe(1);
  });

  it("a suspension also releases a booking in progress whose key was not picked up, so the Bocal cannot hand it over", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    await suspendUser(staff, "alice", 30, "key left in the room last week", at(10, 2));
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CANCELLED");
    await expect(findLockableBooking("alice", at(10, 3))).rejects.toThrow(/no booking/);
    await expect(lockKey(staff, b.id, at(10, 3))).rejects.toThrow();
    expect((await db.roomKey.findFirstOrThrow()).status).toBe("AT_BOCAL");
  });
});

describe("who can manage whom", () => {
  it("staff manage students only; admins manage staff; nobody manages themselves", async () => {
    const [alice, staff, , admin] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF"), makeUser("bocal2", "STAFF"), makeUser("boss", "ADMIN")]);
    await expect(suspendUser(alice, "bocal", 3, "nope", at(9))).rejects.toThrow(/Bocal staff/);
    await expect(suspendUser(staff, "bocal2", 3, "nope", at(9))).rejects.toThrow(/Only admins/);
    await expect(suspendUser(staff, "bocal", 3, "nope", at(9))).rejects.toThrow(/your own account/);
    await expect(suspendUser(staff, "alice", 0, "too short", at(9))).rejects.toThrow();
    await expect(suspendUser(staff, "alice", 3, "", at(9))).rejects.toThrow(/reason/);

    await suspendUser(staff, "alice", 3, "left the key in the room", at(9));
    await suspendUser(admin, "bocal2", 1, "test", at(9));
    await liftSuspension(staff, "alice", at(10));
    expect((await db.user.findUniqueOrThrow({ where: { id: alice.id } })).suspendedUntil).toBeNull();
    await expect(liftSuspension(staff, "alice", at(10))).rejects.toThrow(/not suspended/);
  });

  it("only admins change roles, never their own, and the last admin stays", async () => {
    const [, staff, a1, a2] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF"), makeUser("admin1", "ADMIN"), makeUser("admin2", "ADMIN")]);
    await expect(setRole(staff, "alice", "ADMIN", at(9))).rejects.toThrow(/Only admins/);
    await expect(setRole(a1, "admin1", "STUDENT", at(9))).rejects.toThrow(/your own role/);
    await expect(setRole(a1, "nobody", "STAFF", at(9))).rejects.toThrow(/No user @nobody/);
    await expect(setRole(a1, "<script>", "STAFF", at(9))).rejects.toThrow(/not a valid 42 login/);

    // Two admins demote each other at the same moment: exactly one succeeds.
    const results = await Promise.allSettled([setRole(a1, "admin2", "STUDENT", at(9)), setRole(a2, "admin1", "STUDENT", at(9))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.user.count({ where: { role: "ADMIN" } })).toBe(1);
    expect(await db.auditEvent.count({ where: { action: "ROLE_CHANGED" } })).toBe(1);
  });
});

describe("roles from ADMIN_LOGINS / STAFF_LOGINS", () => {
  it("promotes every listed user at startup, never demotes, and records it", async () => {
    const saved = { admin: [...env.adminLogins], staff: [...env.staffLogins] };
    env.adminLogins.splice(0, Infinity, "alice", "bob", "carol", "ghost");
    env.staffLogins.splice(0, Infinity, "dave", "alice");
    try {
      await Promise.all([makeUser("alice"), makeUser("bob", "STAFF"), makeUser("carol", "ADMIN"), makeUser("dave"), makeUser("erin", "ADMIN")]);
      const { promoted } = await syncConfiguredRoles(at(9));
      expect(promoted.sort()).toEqual(["@alice → admin", "@bob → admin", "@dave → staff"]);
      const roles = Object.fromEntries((await db.user.findMany()).map((u) => [u.login, u.role]));
      // erin is not listed but stays admin: configuration only adds rights.
      expect(roles).toEqual({ alice: "ADMIN", bob: "ADMIN", carol: "ADMIN", dave: "STAFF", erin: "ADMIN" });
      expect(await db.auditEvent.count({ where: { action: "ROLE_CHANGED", actorId: null } })).toBe(3);
      expect((await syncConfiguredRoles(at(9, 1))).promoted).toEqual([]); // idempotent
    } finally {
      env.adminLogins.splice(0, Infinity, ...saved.admin);
      env.staffLogins.splice(0, Infinity, ...saved.staff);
    }
  });
});

describe("roles at sign-in", () => {
  const profile = (login: string, id: number, staff = false) => ({ id, login, "staff?": staff });
  const roleEvents = (targetId: string) => db.auditEvent.findMany({ where: { action: "ROLE_CHANGED", targetId }, orderBy: { id: "asc" } });

  it("42 staff become staff once, on the record, and an admin's demotion sticks", async () => {
    const admin = await makeUser("boss", "ADMIN");
    const user = await upsertFtUser(profile("teacher", 9001, true), at(9));
    expect(user.role).toBe("STAFF");
    expect(await roleEvents(user.id)).toMatchObject([{ actorId: null, detail: "student → staff (from 42 staff account)" }]);
    await setRole(admin, "teacher", "STUDENT", at(10));
    expect((await upsertFtUser(profile("teacher", 9001, true), at(11))).role).toBe("STUDENT");
    expect(await roleEvents(user.id)).toHaveLength(2);
  });

  it("an existing student who becomes 42 staff is promoted, and ordinary sign-ins change nothing", async () => {
    const user = await upsertFtUser(profile("erin", 9002), at(9));
    expect(user.role).toBe("STUDENT");
    expect(await roleEvents(user.id)).toHaveLength(0);
    expect((await upsertFtUser(profile("erin", 9002, true), at(10))).role).toBe("STAFF");
    expect((await upsertFtUser(profile("erin", 9002), at(11))).role).toBe("STAFF");
    expect(await roleEvents(user.id)).toHaveLength(1);
  });

  it("refuses a demotion that ADMIN_LOGINS would undo", async () => {
    const saved = [...env.adminLogins];
    env.adminLogins.splice(0, Infinity, "carol");
    try {
      const admin = await makeUser("boss", "ADMIN");
      const carol = await upsertFtUser(profile("carol", 9003), at(9));
      expect(carol.role).toBe("ADMIN");
      expect(await roleEvents(carol.id)).toMatchObject([{ detail: "student → admin (from ADMIN_LOGINS)" }]);
      await expect(setRole(admin, "carol", "STUDENT", at(10))).rejects.toMatchObject({ code: "LISTED" });
      env.adminLogins.splice(0, Infinity);
      expect((await setRole(admin, "carol", "STUDENT", at(11))).role).toBe("STUDENT");
    } finally {
      env.adminLogins.splice(0, Infinity, ...saved);
    }
  });
});

describe("settings and audit trail", () => {
  it("only admins change rules; unknown or prototype keys are ignored; changes are recorded", async () => {
    const [alice, admin] = await Promise.all([makeUser("alice"), makeUser("boss", "ADMIN")]);
    await expect(updateSettings(alice, { maxDurationMinutes: 90 })).rejects.toThrow(/Only admins/);

    const input = JSON.parse('{"__proto__": {"polluted": true}, "constructor": 1, "maxDurationMinutes": 90, "strikesToSuspend": 0}');
    const next = await updateSettings(admin, input);
    expect(next.maxDurationMinutes).toBe(90);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.hasOwn(await getSettings(), "constructor")).toBe(false);

    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "SETTINGS_CHANGED" } });
    expect(audit.detail).toMatch(/Maximum booking \(min\): 60 → 90/);
    expect(audit.actorId).toBe(admin.id);
  });

  it("with suspension turned off, strikes never suspend", async () => {
    const [admin, staff, alice] = await Promise.all([makeUser("boss", "ADMIN"), makeUser("bocal", "STAFF"), makeUser("alice")]);
    await updateSettings(admin, { strikesToSuspend: 0 });
    for (let i = 0; i < 4; i++) await addManualStrike(staff, "alice", `strike ${i}`, at(9, i));
    expect((await db.user.findUniqueOrThrow({ where: { id: alice.id } })).suspendedUntil).toBeNull();
  });

  it("the audit trail is append-only", async () => {
    const staff = await makeUser("bocal", "STAFF");
    await makeUser("alice");
    await addManualStrike(staff, "alice", "test", at(9));
    await expect(db.auditEvent.updateMany({ data: { detail: "changed" } })).rejects.toThrow(/append-only/);
    await expect(db.auditEvent.deleteMany()).rejects.toThrow(/append-only/);
  });
});

describe("terminal", () => {
  it("shows students their strikes and lets staff manage from the keyboard", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    expect(text(await runCommand(alice, "strikes", at(9)))).toMatch(/No strikes/);
    expect(text(await runCommand(alice, "suspend bob 3 test", at(9)))).toMatch(/Bocal staff only/);

    expect(text(await runCommand(staff, "strike alice left the room messy", at(9)))).toMatch(/\+1 strike for @alice/);
    expect(text(await runCommand(alice, "strikes", at(9, 1)))).toMatch(/1 active strike[\s\S]*Added by staff/);
    expect(text(await runCommand(staff, "user alice", at(9, 2)))).toMatch(/@alice[\s\S]*1 active strike/);
    expect(text(await runCommand(staff, "unstrike 1 valid excuse", at(9, 3)))).toMatch(/Strike #1 removed/);
    expect(text(await runCommand(staff, "suspend alice 2 key left in the room", at(9, 4)))).toMatch(/@alice cannot book until/);
    expect(text(await runCommand(alice, "whoami", at(9, 5)))).toMatch(/Booking suspended until/);
    expect(text(await runCommand(staff, "unsuspend alice", at(9, 6)))).toMatch(/@alice can book again/);
    expect(text(await runCommand(staff, "role alice admin", at(9, 7)))).toMatch(/Only admins/);
  });
});
