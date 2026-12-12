import "server-only";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { assertRole } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { normalize } from "@/lib/availability";
import { assertTransition } from "@/lib/booking/state";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { dayBounds, getMainRoom, minutesInDay } from "@/lib/rooms";
import { formatDateShort, formatMinutes, isValidDate, WEEKDAYS } from "@/lib/time";

type Actor = Pick<SessionUser, "id" | "role" | "login">;

const Window = z.object({ startMin: z.number().int().min(0).max(1440), endMin: z.number().int().min(0).max(1440) });
export const WeeklySchema = z.array(z.object({ weekday: z.number().int().min(0).max(6), windows: z.array(Window).max(6) })).length(7);

/** Replaces the weekly opening hours. Existing bookings are kept (rules are not retroactive). */
export async function saveWeeklyHours(actor: Actor, input: unknown) {
  assertRole(actor, "STAFF");
  const days = WeeklySchema.parse(input);
  const rows = days.flatMap((d) => {
    for (const w of d.windows) {
      if (w.endMin <= w.startMin) throw new DomainError(`${formatMinutes(w.startMin)}–${formatMinutes(w.endMin)}: the end must be after the start.`);
    }
    return normalize(d.windows.map((w) => ({ start: w.startMin, end: w.endMin }))).map((w) => ({ weekday: d.weekday, startMin: w.start, endMin: w.end }));
  });
  const room = await getMainRoom();
  const summary = WEEKDAYS.map((name, day) => {
    const w = rows.filter((r) => r.weekday === day);
    return w.length ? `${name.slice(0, 3)} ${w.map((r) => `${formatMinutes(r.startMin)}–${formatMinutes(r.endMin)}`).join(" ")}` : null;
  })
    .filter(Boolean)
    .join(", ");
  await db.$transaction(async (tx) => {
    await tx.availabilityRule.deleteMany({ where: { roomId: room.id } });
    await tx.availabilityRule.createMany({ data: rows.map((r) => ({ ...r, roomId: room.id })) });
    await recordAudit(tx, { action: "HOURS_CHANGED", actorId: actor.id, detail: summary || "Closed every day" });
  });
}

export const ExceptionSchema = z.object({
  date: z.string().refine(isValidDate, "Pick a valid date."),
  type: z.enum(["CLOSED", "OPEN"]),
  startMin: z.number().int().min(0).max(1440).nullable(),
  endMin: z.number().int().min(0).max(1440).nullable(),
  reason: z.string().trim().min(2, "Add a short reason students will see.").max(120),
});

/**
 * Adds a closure or extra opening. A closure cancels the reserved bookings it
 * covers and returns how many were cancelled.
 */
export async function addException(actor: Actor, input: unknown): Promise<{ cancelled: number }> {
  assertRole(actor, "STAFF");
  const e = ExceptionSchema.parse(input);
  const partial = e.startMin !== null && e.endMin !== null;
  if ((e.startMin === null) !== (e.endMin === null)) throw new DomainError("Set both a start and an end time, or neither for the whole day.");
  if (partial && e.endMin! <= e.startMin!) throw new DomainError("The end time must be after the start time.");
  if (e.type === "OPEN" && !partial) throw new DomainError("An extra opening needs a start and end time.");

  const room = await getMainRoom();
  return db.$transaction(async (tx) => {
    await tx.availabilityException.create({ data: { ...e, roomId: room.id } });
    if (e.type !== "CLOSED") {
      await recordAudit(tx, { action: "CLOSURE_ADDED", actorId: actor.id, detail: describe(e) });
      return { cancelled: 0 };
    }

    const { start, end } = dayBounds(e.date, env.timeZone);
    const affected = (
      await tx.booking.findMany({ where: { roomId: room.id, status: "CONFIRMED", startAt: { gte: start, lt: end } } })
    ).filter((b) => !partial || (minutesInDay(b.startAt, start) < e.endMin! && minutesInDay(b.endAt, start) > e.startMin!));
    assertTransition("CONFIRMED", "CANCELLED");
    for (const b of affected) {
      await tx.booking.update({
        where: { id: b.id, status: "CONFIRMED" },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: actor.id, cancelReason: `Room closed: ${e.reason}` },
      });
    }
    await recordAudit(tx, { action: "CLOSURE_ADDED", actorId: actor.id, detail: `${describe(e)}${affected.length ? ` · ${affected.length} booking(s) cancelled` : ""}` });
    return { cancelled: affected.length };
  });
}

function describe(e: { date: string; type: "CLOSED" | "OPEN"; startMin: number | null; endMin: number | null; reason: string }) {
  const when = e.startMin !== null && e.endMin !== null ? ` ${formatMinutes(e.startMin)}–${formatMinutes(e.endMin)}` : " (all day)";
  return `${e.type === "CLOSED" ? "Closed" : "Extra opening"} ${formatDateShort(e.date)}${when}: ${e.reason}`;
}

export async function deleteException(actor: Actor, id: string) {
  assertRole(actor, "STAFF");
  await db.$transaction(async (tx) => {
    const e = await tx.availabilityException.findUnique({ where: { id } });
    if (!e) throw new DomainError("This closure was already removed.", "NOT_FOUND");
    await tx.availabilityException.delete({ where: { id } });
    await recordAudit(tx, { action: "CLOSURE_REMOVED", actorId: actor.id, detail: describe(e) });
  });
}
