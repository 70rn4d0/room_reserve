// Shared setup for integration tests (real Postgres test database).
import { db } from "@/lib/db";
import { fromLocal } from "@/lib/time";
import type { Role } from "@/generated/prisma/client";

export const TZ = "Africa/Lagos"; // fixed UTC+1, see vitest.config.mts
export const DAY = "2026-12-14"; // Monday
export const at = (h: number, m = 0, date = DAY) => fromLocal(date, h * 60 + m, TZ);
export const H = (h: number, m = 0) => h * 60 + m;

let ftId = 1;
export async function makeUser(login: string, role: Role = "STUDENT") {
  const u = await db.user.create({ data: { ftId: ftId++, login, displayName: login, role } });
  return { id: u.id, login: u.login, role: u.role, displayName: u.displayName, avatarUrl: null, suspendedUntil: null };
}

/** Empty database with one room, one key, and Mon–Fri 09:00–18:00. */
export async function resetDatabase() {
  await db.$executeRawUnsafe(
    `TRUNCATE "AuditEvent", "Strike", "KeyEvent", "RoomKey", "Booking", "AvailabilityException", "AvailabilityRule", "Room", "Session", "Setting", "User" RESTART IDENTITY CASCADE`,
  );
  await db.room.create({
    data: {
      name: "Meeting Room",
      keys: { create: { label: "Key 1" } },
      rules: { create: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMin: H(9), endMin: H(18) })) },
    },
  });
}
