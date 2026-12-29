"use client";

import { ArrowRight, CalendarCheck2, Clock, KeyRound, Lock, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { bookAction } from "@/app/actions";
import { DayTimeline, TimelineLegend, type TimelineBooking } from "@/components/day-timeline";
import { useAction } from "@/components/use-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { earliestStart, freeIntervals, startTimes, type Interval } from "@/lib/availability";
import type { BookingSettings } from "@/lib/settings-defaults";
import { formatDateRelative, formatDuration, formatMinutes } from "@/lib/time";

export type PlannerDay = {
  date: string;
  windows: Interval[];
  closedReason: string | null;
  /** Live bookings as [start, bufferEnd) for availability maths. */
  busy: Interval[];
  bookings: TimelineBooking[];
};

type Props = {
  days: PlannerDay[];
  today: string;
  nowMinutes: number;
  settings: BookingSettings;
  minutesLeftByDate: Record<string, number>;
  upcomingLeft: number;
  /** Set when the student is suspended: booking is turned off until then. */
  suspendedLabel: string | null;
  /** Fairness rules in plain words, written on the server (fairnessRules). */
  rules: string[];
};

/** Pick a day, a duration, then a start time. Availability is computed live; the server re-checks everything. */
export function BookingPlanner({ days, today, nowMinutes, settings, minutesLeftByDate, upcomingLeft, suspendedLabel, rules }: Props) {
  const router = useRouter();
  const { run, isBusy } = useAction();
  const firstOpen = days.find((d) => d.windows.length > 0)?.date ?? today;
  const [date, setDate] = useState(firstOpen);
  const durations: number[] = [];
  for (let d = settings.minDurationMinutes; d <= settings.maxDurationMinutes; d += settings.slotMinutes) durations.push(d);
  const [duration, setDuration] = useState(() => durations.find((d) => d >= 30) ?? durations[0]);
  const [start, setStart] = useState<number | null>(null);

  const day = days.find((d) => d.date === date)!;
  const minutesLeft = minutesLeftByDate[date] ?? settings.maxMinutesPerDay;
  const earliest = (minutes: number) => earliestStart(nowMinutes, settings.slotMinutes, minutes, settings.pickupGraceMinutes);
  const notBefore = date === today ? earliest(duration) : null;
  const free = freeIntervals(day.windows, day.busy, settings.bufferMinutes, notBefore);
  const starts = startTimes(free, duration, settings.slotMinutes);
  // Every grid time inside opening hours, so taken ones can be shown too.
  const allSlots: number[] = [];
  for (const w of day.windows) {
    for (let s = Math.ceil(w.start / settings.slotMinutes) * settings.slotMinutes; s + duration <= w.end; s += settings.slotMinutes) {
      if (notBefore === null || s >= notBefore) allSlots.push(s); // past times today are hidden, not shown as taken
    }
  }
  const startSet = new Set(starts);
  const selected = start !== null && startSet.has(start) ? start : null;
  const overDaily = duration > minutesLeft;
  const blocked = suspendedLabel
    ? `Your booking access is suspended until ${suspendedLabel}.`
    : upcomingLeft <= 0 ? `You already have the maximum of ${settings.maxUpcomingBookings} upcoming bookings.` : overDaily ? (minutesLeft <= 0 ? "You reached your daily limit for this day." : `You have ${formatDuration(minutesLeft)} left this day — choose a shorter duration.`) : null;

  const groups = [
    { label: "Morning", slots: allSlots.filter((s) => s < 12 * 60) },
    { label: "Afternoon", slots: allSlots.filter((s) => s >= 12 * 60 && s < 18 * 60) },
    { label: "Evening", slots: allSlots.filter((s) => s >= 18 * 60) },
  ].filter((g) => g.slots.length);

  function confirmBooking() {
    if (selected === null) return;
    run("book", () => bookAction({ date, startMin: selected, durationMin: duration }), () => {
      router.push("/bookings?booked=1");
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        {/* 1. Day */}
        <Card className="p-5">
          <StepTitle n={1} title="Choose a day" />
          <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1">
            {days.map((d) => {
              const closed = d.windows.length === 0;
              const active = d.date === date;
              const [, , dd] = d.date.split("-");
              return (
                <button
                  key={d.date}
                  type="button"
                  disabled={closed}
                  onClick={() => {
                    setDate(d.date);
                    setStart(null);
                  }}
                  aria-pressed={active}
                  title={d.closedReason ?? (closed ? "Closed" : undefined)}
                  className={cn(
                    "flex w-[4.5rem] shrink-0 flex-col items-center rounded-xl border px-2 py-3 transition",
                    active ? "border-brand bg-brand/10 text-fg shadow-[0_0_0_1px_var(--color-brand)]" : "border-line bg-surface-2 hover:border-line-strong",
                    closed && "cursor-not-allowed opacity-40",
                  )}
                >
                  <span className={cn("text-xs", active ? "text-brand" : "text-muted")}>{formatDateRelative(d.date, today).split(" ")[0]}</span>
                  <span className="text-xl font-semibold">{Number(dd)}</span>
                  <span className="text-[10px] text-faint">{closed ? "closed" : `${startTimes(freeIntervals(d.windows, d.busy, settings.bufferMinutes, d.date === today ? earliest(settings.minDurationMinutes) : null), settings.minDurationMinutes, settings.slotMinutes).length ? "free" : "full"}`}</span>
                </button>
              );
            })}
          </div>
          {day.closedReason && <p className="mt-3 text-sm text-reserved">Closed: {day.closedReason}</p>}
        </Card>

        {/* 2. Duration */}
        <Card className="p-5">
          <StepTitle n={2} title="How long?" hint={`Up to ${formatDuration(settings.maxDurationMinutes)}`} />
          <div className="mt-4 flex flex-wrap gap-2">
            {durations.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDuration(d)}
                aria-pressed={d === duration}
                className={cn(
                  "h-10 rounded-xl border px-4 text-sm font-medium transition",
                  d === duration ? "border-brand bg-brand/10 text-brand" : "border-line bg-surface-2 text-muted hover:border-line-strong hover:text-fg",
                  d > minutesLeft && "opacity-50",
                )}
              >
                {formatDuration(d)}
              </button>
            ))}
          </div>
        </Card>

        {/* 3. Start time */}
        <Card className="p-5">
          <StepTitle n={3} title="Pick a start time" hint={`${starts.length} available`} />
          <div className="mt-4">
            <DayTimeline
              windows={day.windows}
              bookings={day.bookings}
              nowMinutes={date === today ? nowMinutes : null}
              selection={selected !== null ? { start: selected, end: selected + duration } : null}
            />
            <div className="mt-2">
              <TimelineLegend />
            </div>
          </div>
          {groups.length === 0 ? (
            <p className="mt-6 text-center text-sm text-muted">The room is closed this day.</p>
          ) : (
            <div className="mt-6 space-y-5">
              {groups.map((g) => (
                <div key={g.label}>
                  <p className="mb-2 text-xs font-medium tracking-wider text-faint uppercase">{g.label}</p>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-8">
                    {g.slots.map((s) => {
                      const ok = startSet.has(s);
                      const isSel = s === selected;
                      return (
                        <button
                          key={s}
                          type="button"
                          disabled={!ok}
                          onClick={() => setStart(s)}
                          aria-pressed={isSel}
                          aria-label={`${formatMinutes(s)}${ok ? "" : " (taken)"}`}
                          className={cn(
                            "h-10 rounded-lg border font-mono text-sm transition",
                            isSel
                              ? "border-brand bg-brand text-brand-ink font-semibold shadow-[0_6px_20px_-6px_rgba(0,186,188,.7)]"
                              : ok
                                ? "border-line bg-surface-2 hover:border-brand/60 hover:text-brand"
                                : "cursor-not-allowed border-transparent bg-transparent text-faint line-through decoration-faint/60",
                          )}
                        >
                          {formatMinutes(s)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {starts.length === 0 && <p className="text-center text-sm text-muted">No free {formatDuration(duration)} slot this day. Try a shorter duration or another day.</p>}
            </div>
          )}
        </Card>
      </div>

      {/* Summary */}
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Card className="overflow-hidden">
          <div className="border-b border-line bg-surface-2/60 p-5">
            <p className="text-sm text-muted">Your booking</p>
            {selected !== null ? (
              <>
                <p className="mt-1 text-2xl font-semibold tracking-tight">
                  {formatMinutes(selected)} – {formatMinutes(selected + duration)}
                </p>
                <p className="text-muted">
                  {formatDateRelative(date, today)} · {formatDuration(duration)}
                </p>
              </>
            ) : (
              <p className="mt-1 text-lg text-faint">Pick a start time</p>
            )}
          </div>
          <ul className="space-y-3 p-5 text-sm text-muted">
            <li className="flex gap-3">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-brand" />
              Get the key at the Bocal at your start time (up to {settings.pickupEarlyMinutes} min early).
            </li>
            <li className="flex gap-3">
              <Clock className="mt-0.5 size-4 shrink-0 text-brand" />
              Return it by the end time so the next student can use the room.
            </li>
            <li className="flex gap-3">
              <Lock className="mt-0.5 size-4 shrink-0 text-brand" />
              {formatDuration(minutesLeft)} left for this day · {Math.max(0, upcomingLeft)} booking{upcomingLeft === 1 ? "" : "s"} left
            </li>
            {rules.map((rule) => (
              <li key={rule} className="flex gap-3">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-reserved" />
                {rule}
              </li>
            ))}
          </ul>
          <div className="p-5 pt-0">
            {blocked && <p className="mb-3 rounded-lg bg-reserved/10 px-3 py-2 text-sm text-reserved">{blocked}</p>}
            <Button
              size="lg"
              className="w-full"
              disabled={selected === null || Boolean(blocked)}
              loading={isBusy("book")}
              onClick={confirmBooking}
              icon={<CalendarCheck2 className="size-5" />}
            >
              Confirm booking
            </Button>
            <p className="mt-3 text-center font-mono text-xs text-faint">
              or in the terminal: book {date === today ? "" : `${date} `}
              {selected !== null ? formatMinutes(selected) : "14:00"} {duration}m <ArrowRight className="inline size-3" />
            </p>
          </div>
        </Card>
      </aside>
    </div>
  );
}

function StepTitle({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-3 font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-brand/15 font-mono text-xs text-brand">{n}</span>
        {title}
      </h2>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}
