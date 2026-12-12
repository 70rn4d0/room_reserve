import { ArrowRight, CalendarPlus, KeyRound, SquareTerminal, Undo2, UserCheck } from "lucide-react";
import Link from "next/link";
import { BookingCard } from "@/components/booking-card";
import { DayTimeline, TimelineLegend } from "@/components/day-timeline";
import { StatusHero } from "@/components/status-hero";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { listBookingsOfDay, listUpcomingForUser } from "@/lib/booking/service";
import { env } from "@/lib/env";
import { getMainRoom, getOpening } from "@/lib/rooms";
import { getSettings } from "@/lib/settings";
import { getRoomStatus } from "@/lib/status";
import { formatDateShort, formatDuration, formatMinutes, toLocal } from "@/lib/time";
import { toBookingView, toTimeline } from "@/lib/views";

export default async function HomePage() {
  const user = await requirePageUser();
  const now = new Date();
  const local = toLocal(now, env.timeZone);
  const room = await getMainRoom();
  const [status, mine, todayRows, opening, settings] = await Promise.all([
    getRoomStatus(now),
    listUpcomingForUser(user.id, now),
    listBookingsOfDay(local.date),
    getOpening(room.id, [local.date]),
    getSettings(),
  ]);
  const today = opening.get(local.date)!;
  const timeline = toTimeline(todayRows, local.date, user.id);
  const firstName = user.displayName.split(" ")[0] || user.login;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{formatDateShort(local.date)}</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hi {firstName} 👋</h1>
        </div>
        <ButtonLink href="/book" size="lg" icon={<CalendarPlus className="size-5" />}>
          Book the room
        </ButtonLink>
      </div>

      <StatusHero status={status} viewerLogin={user.login} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Today"
              description={today.closedReason ? `Closed — ${today.closedReason}` : today.windows.length ? `Open ${today.windows.map((w) => `${formatMinutes(w.start)}–${formatMinutes(w.end)}`).join(", ")}` : "Closed today"}
              action={<TimelineLegend />}
            />
            <div className="px-5 pt-5 pb-3">
              <DayTimeline windows={today.windows} bookings={timeline} nowMinutes={local.minutes} />
            </div>
            {timeline.length > 0 ? (
              <ul className="divide-y divide-line border-t border-line">
                {timeline.map((b) => (
                  <li key={b.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span className="font-mono text-muted">
                      {formatMinutes(b.start)}–{formatMinutes(b.end)}
                    </span>
                    <span className={b.mine ? "font-medium text-brand" : ""}>
                      @{b.login}
                      {b.mine && " (you)"}
                    </span>
                    <span className="w-24 text-right text-xs text-muted">{b.status === "ACTIVE" ? "🔑 key out" : b.status === "COMPLETED" ? "done" : "reserved"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t border-line px-5 py-4 text-sm text-muted">No bookings yet today.</p>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title="How it works" description={`Max ${formatDuration(settings.maxDurationMinutes)} per booking · ${formatDuration(settings.maxMinutesPerDay)} per day`} />
            <ol className="grid gap-px bg-line sm:grid-cols-3">
              {[
                { icon: <CalendarPlus className="size-5" />, title: "1 · Book a slot", text: "Pick a free time in the opening hours." },
                { icon: <UserCheck className="size-5" />, title: "2 · Get the key", text: "Go to the Bocal at your start time. They lock the key to your login." },
                { icon: <Undo2 className="size-5" />, title: "3 · Bring it back", text: "Return the key on time. The Bocal unlocks it for the next student." },
              ].map((s) => (
                <li key={s.title} className="bg-surface p-5">
                  <span className="text-brand">{s.icon}</span>
                  <p className="mt-3 font-medium">{s.title}</p>
                  <p className="mt-1 text-sm text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Your bookings" icon={<KeyRound className="size-4" />} action={mine.length > 0 ? <Link href="/bookings" className="text-sm text-brand hover:underline">All</Link> : null} />
            <div className="space-y-3 p-4">
              {mine.length ? (
                mine.map((b, i) => <BookingCard key={b.id} booking={toBookingView(b, now)} highlight={i === 0} />)
              ) : (
                <EmptyState icon={<CalendarPlus className="size-5" />} title="No upcoming bookings">
                  <ButtonLink href="/book" variant="secondary" size="sm" className="mt-2">
                    Find a free slot <ArrowRight className="size-4" />
                  </ButtonLink>
                </EmptyState>
              )}
            </div>
          </Card>

          <Card className="relative overflow-hidden">
            <div className="pointer-events-none absolute -top-20 -right-20 size-48 rounded-full bg-brand/10 blur-3xl" />
            <div className="relative p-5">
              <SquareTerminal className="size-6 text-brand" />
              <p className="mt-3 font-semibold">Prefer the keyboard?</p>
              <p className="mt-1 text-sm text-muted">Do everything from the terminal — open it anywhere with Ctrl + `.</p>
              <div className="mt-4 space-y-1.5 rounded-xl border border-line bg-[#07090c] p-3 font-mono text-xs">
                <p>
                  <span className="text-muted">$</span> slots tomorrow
                </p>
                <p>
                  <span className="text-muted">$</span> book tomorrow 14:00 45m
                </p>
                <p>
                  <span className="text-muted">$</span> status
                </p>
              </div>
              <ButtonLink href="/terminal" variant="secondary" size="sm" className="mt-4 w-full">
                Open terminal
              </ButtonLink>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
