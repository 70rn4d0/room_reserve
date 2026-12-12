import { CalendarPlus, CheckCircle2, History, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { BookingCard } from "@/components/booking-card";
import { BookingStatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { listPastForUser, listUpcomingForUser } from "@/lib/booking/service";
import { env } from "@/lib/env";
import { getSettings } from "@/lib/settings";
import { fairnessRules, listStrikes, STRIKE_LABEL } from "@/lib/strikes";
import { formatDateShort, toLocal } from "@/lib/time";
import { toBookingView } from "@/lib/views";

export const metadata: Metadata = { title: "My bookings" };

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  const user = await requirePageUser();
  const now = new Date();
  const [{ booked }, upcoming, past, strikes, settings] = await Promise.all([
    searchParams,
    listUpcomingForUser(user.id, now),
    listPastForUser(user.id, now),
    listStrikes(user.id, 20),
    getSettings(),
  ]);
  const tz = env.timeZone;
  const activeStrikes = strikes.filter((s) => !s.removedAt && s.expiresAt > now);
  const suspendedLabel = user.suspendedUntil && user.suspendedUntil > now ? formatDateShort(toLocal(user.suspendedUntil, tz).date) : null;

  return (
    <>
      <PageHeader
        title="My bookings"
        description="Your reservations and what to do next."
        action={
          <ButtonLink href="/book" icon={<CalendarPlus className="size-4" />}>
            New booking
          </ButtonLink>
        }
      />

      {booked && upcoming.length > 0 && (
        <div className="mb-6 flex animate-slide-up items-start gap-3 rounded-2xl border border-free/30 bg-free/10 p-4">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-free" />
          <div>
            <p className="font-medium text-free">You&apos;re booked!</p>
            <p className="text-sm text-muted">At your start time, go to the Bocal: they will hand you the key and lock it to your login.</p>
          </div>
        </div>
      )}

      {suspendedLabel && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-overdue/30 bg-overdue/10 p-4">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-overdue" />
          <div>
            <p className="font-medium text-overdue">You can&apos;t book until {suspendedLabel}</p>
            <p className="text-sm text-muted">This happens after a no-show (key not picked up) or a late key return. If you think it&apos;s a mistake, talk to the Bocal.</p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Upcoming" description={`${upcoming.length} booking${upcoming.length === 1 ? "" : "s"}`} />
          <div className="space-y-3 p-4">
            {upcoming.length ? (
              upcoming.map((b, i) => <BookingCard key={b.id} booking={toBookingView(b, now)} highlight={i === 0} />)
            ) : (
              <EmptyState icon={<CalendarPlus className="size-5" />} title="Nothing booked">
                Reserve a slot from the Book page or type <code className="text-brand">book 14:00 30m</code> in the terminal.
              </EmptyState>
            )}
          </div>
        </Card>

        {activeStrikes.length > 0 && (
          <Card className="lg:col-span-2">
            <CardHeader
              title="Your strikes"
              icon={<ShieldAlert className="size-4" />}
              description={`${activeStrikes.length} active${settings.strikesToSuspend > 0 ? ` of ${settings.strikesToSuspend}` : ""}. ${fairnessRules(settings).join(" ")}`}
            />
            <ul className="divide-y divide-line">
              {activeStrikes.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span>
                    <span className="font-medium">{STRIKE_LABEL[s.reason]}</span>
                    <span className="text-muted">
                      {" "}
                      · {formatDateShort(toLocal(s.createdAt, tz).date)}
                      {s.bookingId && ` · booking #${s.bookingId}`}
                      {s.note && ` · ${s.note}`}
                    </span>
                  </span>
                  <span className="text-xs text-muted">counts until {formatDateShort(toLocal(s.expiresAt, tz).date)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader title="History" icon={<History className="size-4" />} description="Your last 20 bookings" />
          {past.length ? (
            <ul className="divide-y divide-line">
              {past.map((b) => {
                const v = toBookingView(b, now);
                return (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div>
                      <p>
                        {v.dateLabel} · {v.start}–{v.end}
                      </p>
                      <p className="text-xs text-muted">
                        <span className="font-mono">#{b.id}</span>
                        {b.cancelReason && ` · ${b.cancelReason}`}
                      </p>
                    </div>
                    <BookingStatusBadge status={b.status} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title="No history yet" />
          )}
        </Card>
      </div>
    </>
  );
}
