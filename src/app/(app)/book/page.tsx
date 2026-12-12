import type { Metadata } from "next";
import { BookingPlanner, type PlannerDay } from "@/components/booking-planner";
import { PageHeader } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { LIVE_STATUSES } from "@/lib/booking/state";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { busyOf, dayBounds, getDayBookings, getMainRoom, getOpening } from "@/lib/rooms";
import { getSettings } from "@/lib/settings";
import { fairnessRules } from "@/lib/strikes";
import { addDays, formatDateShort, toLocal } from "@/lib/time";
import { ShieldAlert } from "lucide-react";

export const metadata: Metadata = { title: "Book" };

export default async function BookPage() {
  const user = await requirePageUser();
  const now = new Date();
  const tz = env.timeZone;
  const local = toLocal(now, tz);
  const [room, settings] = await Promise.all([getMainRoom(), getSettings()]);
  const dates = Array.from({ length: settings.bookingHorizonDays + 1 }, (_, i) => addDays(local.date, i));

  const [opening, dayBookings, mine, upcoming] = await Promise.all([
    getOpening(room.id, dates),
    Promise.all(dates.map((d) => getDayBookings(room.id, d, tz))),
    db.booking.findMany({
      where: {
        userId: user.id,
        status: { in: [...LIVE_STATUSES, "COMPLETED"] },
        startAt: { gte: dayBounds(dates[0], tz).start, lt: dayBounds(dates[dates.length - 1], tz).end },
      },
      select: { startAt: true, endAt: true },
    }),
    db.booking.count({ where: { userId: user.id, status: { in: LIVE_STATUSES }, endAt: { gt: now } } }),
  ]);

  const usedByDate: Record<string, number> = {};
  for (const b of mine) {
    const d = toLocal(b.startAt, tz).date;
    usedByDate[d] = (usedByDate[d] ?? 0) + Math.round((b.endAt.getTime() - b.startAt.getTime()) / 60_000);
  }

  const days: PlannerDay[] = dates.map((date, i) => {
    const o = opening.get(date)!;
    return {
      date,
      windows: o.windows,
      closedReason: o.closedReason,
      busy: busyOf(dayBookings[i]),
      bookings: dayBookings[i].map((b) => ({ id: b.id, start: b.start, end: b.end, login: b.login, status: b.status, mine: b.userId === user.id })),
    };
  });

  const suspendedLabel = user.suspendedUntil && user.suspendedUntil > now ? formatDateShort(toLocal(user.suspendedUntil, tz).date) : null;

  return (
    <>
      <PageHeader title="Book the room" description="Choose a day, how long you need it, and a free start time." />
      {suspendedLabel && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-overdue/30 bg-overdue/10 p-4">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-overdue" />
          <div>
            <p className="font-medium text-overdue">Your booking access is suspended until {suspendedLabel}</p>
            <p className="text-sm text-muted">You can still see free times. See your strikes on the My bookings page, or talk to the Bocal.</p>
          </div>
        </div>
      )}
      <BookingPlanner
        days={days}
        today={local.date}
        nowMinutes={local.minutes}
        settings={settings}
        minutesLeftByDate={Object.fromEntries(dates.map((d) => [d, settings.maxMinutesPerDay - (usedByDate[d] ?? 0)]))}
        upcomingLeft={settings.maxUpcomingBookings - upcoming}
        suspendedLabel={suspendedLabel}
        rules={fairnessRules(settings)}
      />
    </>
  );
}
