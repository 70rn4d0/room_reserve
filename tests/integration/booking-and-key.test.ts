// Runs against the real Postgres test database (docker compose up -d db).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { cancelBooking, createBooking } from "@/lib/booking/service";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { findLockableBooking, lockKey, unlockKey } from "@/lib/key/service";
import { getRoomStatus } from "@/lib/status";
import { runCommand } from "@/lib/terminal/commands";
import { at, DAY, H, makeUser, resetDatabase } from "../support/db";

beforeEach(resetDatabase);

afterAll(async () => {
  await db.$disconnect();
});

describe("booking", () => {
  it("creates a booking inside opening hours", async () => {
    const alice = await makeUser("alice");
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 45 }, at(8));
    expect(b.status).toBe("CONFIRMED");
    expect(b.startAt.toISOString()).toBe("2026-12-14T13:00:00.000Z");
    expect(b.bufferEndAt.toISOString()).toBe("2026-12-14T13:50:00.000Z"); // 45 min + 5 min buffer
  });

  it("never double-books, even when two students submit at the same moment", async () => {
    const [alice, bob] = await Promise.all([makeUser("alice"), makeUser("bob")]);
    const results = await Promise.allSettled([
      createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8)),
      createBooking(bob, { date: DAY, startMin: H(14), durationMin: 30 }, at(8)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(DomainError);
    expect(await db.booking.count()).toBe(1);
  });

  it("the database itself rejects overlapping live bookings", async () => {
    const alice = await makeUser("alice");
    const room = await db.room.findFirstOrThrow();
    const row = { roomId: room.id, userId: alice.id, startAt: at(10), endAt: at(11), bufferEndAt: at(11, 5) };
    await db.booking.create({ data: row });
    await expect(db.booking.create({ data: { ...row, startAt: at(10, 30) } })).rejects.toThrow();
    // A cancelled booking no longer holds the slot.
    await db.booking.updateMany({ data: { status: "CANCELLED" } });
    await expect(db.booking.create({ data: row })).resolves.toBeTruthy();
  });

  it("limits each student's upcoming bookings and daily minutes", async () => {
    const alice = await makeUser("alice");
    await createBooking(alice, { date: DAY, startMin: H(10), durationMin: 30 }, at(8));
    await expect(createBooking(alice, { date: DAY, startMin: H(11), durationMin: 45 }, at(8))).rejects.toThrow(/30 min left/);
    await createBooking(alice, { date: "2026-12-15", startMin: H(10), durationMin: 30 }, at(8));
    await expect(createBooking(alice, { date: "2026-12-16", startMin: H(10), durationMin: 30 }, at(8))).rejects.toThrow(/limit 2/);
  });

  it("lets students cancel only their own bookings", async () => {
    const [alice, bob] = await Promise.all([makeUser("alice"), makeUser("bob")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8));
    await expect(cancelBooking(bob, b.id, undefined, at(9))).rejects.toThrow(/not found/);
    const c = await cancelBooking(alice, b.id, undefined, at(9));
    expect(c.status).toBe("CANCELLED");
    // The slot is free again.
    await expect(createBooking(bob, { date: DAY, startMin: H(14), durationMin: 30 }, at(9))).resolves.toBeTruthy();
  });
});

describe("booking under load and after the start time", () => {
  it("a burst larger than the connection pool does not block itself", async () => {
    const users = await Promise.all(Array.from({ length: 20 }, (_, i) => makeUser(`student${i}`)));
    const results = await Promise.allSettled(users.map((u, i) => createBooking(u, { date: DAY, startMin: H(9) + i * 30, durationMin: 15 }, at(8))));
    // 09:00–18:00 has 18 half-hours; the last two requests are after closing.
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(18);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "RULE" });
  });

  it("students cannot cancel once the booking has started; staff can", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8));
    await expect(cancelBooking(alice, b.id, undefined, at(14))).rejects.toMatchObject({ code: "STARTED" });
    expect((await cancelBooking(staff, b.id, undefined, at(14, 1))).status).toBe("CANCELLED");
  });
});

describe("key lock / unlock", () => {
  it("runs the full flow: book → lock → in use → unlock → free", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 45 }, at(8));

    await expect(lockKey(staff, b.id, at(13, 30))).rejects.toThrow(/Too early/);
    const locked = await lockKey(staff, b.id, at(13, 55));
    expect(locked.login).toBe("alice");

    const status = await getRoomStatus(at(14, 10));
    expect(status.state).toBe("IN_USE");
    expect(status.person?.login).toBe("alice");

    expect((await getRoomStatus(at(14, 50))).state).toBe("OVERDUE");

    const unlocked = await unlockKey(staff, at(14, 52));
    expect(unlocked.lateMinutes).toBe(7);
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("COMPLETED");
    expect((await getRoomStatus(at(14, 53))).state).toBe("FREE");

    const log = await db.keyEvent.findMany({ orderBy: { id: "asc" } });
    expect(log.map((e) => e.action)).toEqual(["LOCKED", "UNLOCKED"]);
    expect(log[1].note).toMatch(/7 min late/);
  });

  it("only one student can hold the key", async () => {
    const [alice, bob, staff] = await Promise.all([makeUser("alice"), makeUser("bob"), makeUser("bocal", "STAFF")]);
    const a = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8));
    const b = await createBooking(bob, { date: DAY, startMin: H(14, 45), durationMin: 30 }, at(8));
    await lockKey(staff, a.id, at(14));
    await expect(lockKey(staff, b.id, at(14, 40))).rejects.toThrow(/already with @alice/);
  });

  it("students cannot lock or unlock the key", async () => {
    const alice = await makeUser("alice");
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8));
    await expect(lockKey(alice, b.id, at(14))).rejects.toThrow(/Bocal staff/);
    await expect(unlockKey(alice, at(14))).rejects.toThrow(/Bocal staff/);
  });

  it("finds the booking to lock from a login", async () => {
    const alice = await makeUser("alice");
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8));
    await expect(findLockableBooking("alice", at(12))).rejects.toThrow(/starts at 14:00/);
    expect((await findLockableBooking("@alice", at(13, 52))).id).toBe(b.id);
  });

  it("the key log is append-only", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    const b = await createBooking(alice, { date: DAY, startMin: H(14), durationMin: 30 }, at(8));
    await lockKey(staff, b.id, at(14));
    await expect(db.keyEvent.updateMany({ data: { note: "edited" } })).rejects.toThrow();
    await expect(db.keyEvent.deleteMany()).rejects.toThrow();
  });
});

describe("terminal", () => {
  it("books, lists and cancels through commands", async () => {
    const alice = await makeUser("alice");
    const text = (r: { lines: { text: string }[][] }) => r.lines.map((l) => l.map((s) => s.text).join("")).join("\n");

    const booked = await runCommand(alice, "book 14:00 30m", at(8));
    expect(text(booked)).toMatch(/Booked #1 — Today 14:00–14:30/);
    expect(booked.refresh).toBe(true);

    expect(text(await runCommand(alice, "bookings", at(8)))).toMatch(/#1/);
    expect(text(await runCommand(alice, "slots", at(8)))).toMatch(/14:00–14:30 @alice/);
    expect(text(await runCommand(alice, "key lock alice", at(13, 55)))).toMatch(/Bocal staff only/);
    expect(text(await runCommand(alice, "cancel 1", at(9)))).toMatch(/Cancelled #1/);
    expect(text(await runCommand(alice, "nope", at(9)))).toMatch(/Command not found/);
    for (const trick of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(text(await runCommand(alice, trick, at(9)))).toMatch(/Command not found/);
    }
  });

  it("lets staff lock and unlock by login", async () => {
    const [alice, staff] = await Promise.all([makeUser("alice"), makeUser("bocal", "STAFF")]);
    await runCommand(alice, "book 14:00 30m", at(8));
    const text = (r: { lines: { text: string }[][] }) => r.lines.map((l) => l.map((s) => s.text).join("")).join("\n");
    expect(text(await runCommand(staff, "key lock alice", at(13, 55)))).toMatch(/Key locked — handed to @alice/);
    expect(text(await runCommand(alice, "status", at(14)))).toMatch(/key is with @alice/);
    expect(text(await runCommand(staff, "key unlock", at(14, 20)))).toMatch(/Key unlocked/);
  });
});
