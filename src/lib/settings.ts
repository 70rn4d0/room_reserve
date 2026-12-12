import "server-only";
import { recordAudit } from "@/lib/audit";
import { assertRole } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { DEFAULT_SETTINGS, SETTING_LIMITS, type BookingSettings } from "@/lib/settings-defaults";

const KEY = "booking";

export async function getSettings(): Promise<BookingSettings> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const stored = (row?.value ?? {}) as Partial<BookingSettings>;
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function updateSettings(actor: Pick<SessionUser, "id" | "role" | "login">, input: Partial<BookingSettings>): Promise<BookingSettings> {
  assertRole(actor, "ADMIN");
  const before = await getSettings();
  const next = { ...before };
  for (const [k, v] of Object.entries(input) as [keyof BookingSettings, number][]) {
    // Own keys only: "__proto__" or "constructor" must not reach the stored object.
    if (!Object.hasOwn(SETTING_LIMITS, k)) continue;
    const limit = SETTING_LIMITS[k];
    if (!Number.isInteger(v) || v < limit.min || v > limit.max) {
      throw new DomainError(`${limit.label} must be a whole number between ${limit.min} and ${limit.max}.`);
    }
    next[k] = v;
  }
  if (next.minDurationMinutes > next.maxDurationMinutes) throw new DomainError("Minimum booking cannot be longer than the maximum.");
  for (const k of ["minDurationMinutes", "maxDurationMinutes", "maxMinutesPerDay"] as const) {
    if (next[k] % next.slotMinutes !== 0) throw new DomainError(`${SETTING_LIMITS[k].label} must be a multiple of the slot size (${next.slotMinutes}).`);
  }
  const changes = (Object.keys(next) as (keyof BookingSettings)[]).filter((k) => next[k] !== before[k]);
  if (!changes.length) return next;
  await db.$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: next, updatedBy: actor.login },
      update: { value: next, updatedBy: actor.login },
    });
    await recordAudit(tx, {
      action: "SETTINGS_CHANGED",
      actorId: actor.id,
      detail: changes.map((k) => `${SETTING_LIMITS[k].label}: ${before[k]} → ${next[k]}`).join(", "),
    });
  });
  return next;
}
