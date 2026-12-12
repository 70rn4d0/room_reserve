import type { Metadata } from "next";
import { ExceptionsEditor, WeeklyHoursEditor } from "@/components/staff/hours-editor";
import { PageHeader } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getMainRoom } from "@/lib/rooms";
import { toLocal } from "@/lib/time";

export const metadata: Metadata = { title: "Opening hours" };

export default async function HoursPage() {
  await requirePageUser("STAFF");
  const room = await getMainRoom();
  const today = toLocal(new Date(), env.timeZone).date;
  const [rules, exceptions] = await Promise.all([
    db.availabilityRule.findMany({ where: { roomId: room.id }, orderBy: { startMin: "asc" } }),
    db.availabilityException.findMany({ where: { roomId: room.id, date: { gte: today } }, orderBy: [{ date: "asc" }, { startMin: "asc" }] }),
  ]);
  const days = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    windows: rules.filter((r) => r.weekday === weekday).map((r) => ({ startMin: r.startMin, endMin: r.endMin })),
  }));

  return (
    <>
      <PageHeader title="Opening hours" description="Set when the room can be booked. Changes apply to new bookings; existing bookings stay unless you add a closure." />
      <div className="grid gap-6 xl:grid-cols-2">
        <WeeklyHoursEditor initial={days} />
        <ExceptionsEditor exceptions={exceptions.map(({ id, date, type, startMin, endMin, reason }) => ({ id, date, type, startMin, endMin, reason }))} today={today} />
      </div>
    </>
  );
}
