"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guard";
import { addException, deleteException, saveWeeklyHours } from "@/lib/availability-admin";
import { cancelBooking, createBooking, markNoShow } from "@/lib/booking/service";
import { getSessionUser } from "@/lib/auth/session";
import { errorMessage, type ActionResult } from "@/lib/errors";
import { LIMITS, rateLimit } from "@/lib/security";
import { lockKey, unlockKey } from "@/lib/key/service";
import { addManualStrike, liftSuspension, removeStrike, setRole, suspendUser } from "@/lib/management";
import { updateSettings } from "@/lib/settings";
import type { BookingSettings } from "@/lib/settings-defaults";
import { env } from "@/lib/env";
import { formatDateShort, toLocal } from "@/lib/time";

// Every action: validate input → check role on the server → call src/lib → refresh.

const suspendedNote = (until: Date | null) => (until ? ` The student can't book until ${formatDateShort(toLocal(until, env.timeZone).date)}.` : "");

async function run<T>(fn: () => Promise<T>, message?: (r: T) => string): Promise<ActionResult<T>> {
  try {
    const user = await getSessionUser();
    if (user) {
      const rl = rateLimit(`action:${user.id}`, LIMITS.action.limit, LIMITS.action.windowMs);
      if (!rl.ok) return { ok: false, error: `Too many actions. Try again in ${rl.retryAfterSeconds}s.` };
    }
    const data = await fn();
    revalidatePath("/", "layout");
    return { ok: true, data, message: message?.(data) };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Invalid input." };
    return { ok: false, error: errorMessage(error) };
  }
}

const BookInput = z.object({ date: z.string(), startMin: z.number().int(), durationMin: z.number().int() });

export async function bookAction(input: z.infer<typeof BookInput>) {
  return run(async () => {
    const user = await requireUser();
    const b = await createBooking(user, BookInput.parse(input));
    return { id: b.id };
  });
}

export async function cancelAction(bookingId: number) {
  return run(async () => cancelBooking(await requireUser(), z.number().int().parse(bookingId)).then(() => undefined), () => "Booking cancelled.");
}

export async function lockKeyAction(bookingId: number) {
  return run(
    async () => lockKey(await requireUser("STAFF"), z.number().int().parse(bookingId)),
    (r) => `Key locked — handed to @${r.login}.`,
  );
}

export async function unlockKeyAction() {
  return run(
    async () => unlockKey(await requireUser("STAFF")),
    (r) => `Key unlocked — back from @${r.login}${r.lateMinutes > 0 ? ` (${r.lateMinutes} min late${r.strike ? ", strike added" : ""})` : ""}.${suspendedNote(r.suspendedUntil)}`,
  );
}

export async function noShowAction(bookingId: number) {
  return run(
    async () => markNoShow(await requireUser("STAFF"), z.number().int().parse(bookingId)),
    (r) => `Marked as no-show — strike added.${suspendedNote(r.suspendedUntil)}`,
  );
}

export async function saveWeeklyHoursAction(input: unknown) {
  return run(async () => saveWeeklyHours(await requireUser("STAFF"), input), () => "Opening hours saved.");
}

export async function addExceptionAction(input: unknown) {
  return run(
    async () => addException(await requireUser("STAFF"), input),
    (r) => (r.cancelled ? `Saved. ${r.cancelled} booking${r.cancelled > 1 ? "s were" : " was"} cancelled.` : "Saved."),
  );
}

export async function deleteExceptionAction(id: string) {
  return run(async () => deleteException(await requireUser("STAFF"), z.string().parse(id)), () => "Removed.");
}

export async function updateSettingsAction(input: Partial<BookingSettings>) {
  return run(
    async () => {
      const user = await requireUser("ADMIN");
      return updateSettings(user, input);
    },
    () => "Rules saved. They apply to new bookings.",
  );
}

// ---------------------------------------------------------------- user management

const SuspendInput = z.object({ login: z.string().max(40), days: z.number().int(), reason: z.string().max(300) });

export async function suspendAction(input: z.infer<typeof SuspendInput>) {
  return run(
    async () => {
      const i = SuspendInput.parse(input);
      return suspendUser(await requireUser("STAFF"), i.login, i.days, i.reason);
    },
    (r) => `@${r.login} cannot book until ${r.untilLabel}.`,
  );
}

export async function liftSuspensionAction(login: string) {
  return run(async () => liftSuspension(await requireUser("STAFF"), z.string().max(40).parse(login)), (r) => `@${r.login} can book again.`);
}

const StrikeInput = z.object({ login: z.string().max(40), note: z.string().max(300) });

export async function addStrikeAction(input: z.infer<typeof StrikeInput>) {
  return run(
    async () => {
      const i = StrikeInput.parse(input);
      return addManualStrike(await requireUser("STAFF"), i.login, i.note);
    },
    (r) => `Strike added to @${r.login}${r.suspendedLabel ? ` — suspended until ${r.suspendedLabel}` : ""}.`,
  );
}

const RemoveStrikeInput = z.object({ id: z.number().int(), note: z.string().max(300) });

export async function removeStrikeAction(input: z.infer<typeof RemoveStrikeInput>) {
  return run(
    async () => {
      const i = RemoveStrikeInput.parse(input);
      return removeStrike(await requireUser("STAFF"), i.id, i.note);
    },
    (r) => `Strike removed from @${r.login}.`,
  );
}

const RoleInput = z.object({ login: z.string().max(40), role: z.enum(["STUDENT", "STAFF", "ADMIN"]) });

export async function setRoleAction(input: z.infer<typeof RoleInput>) {
  return run(
    async () => {
      const i = RoleInput.parse(input);
      return setRole(await requireUser("ADMIN"), i.login, i.role);
    },
    (r) => `@${r.login} is now ${r.role.toLowerCase()}.`,
  );
}
