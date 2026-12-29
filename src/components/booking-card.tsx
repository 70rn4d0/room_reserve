"use client";

import { CalendarDays, KeyRound, Undo2, X } from "lucide-react";
import { cancelAction } from "@/app/actions";
import { useAction } from "@/components/use-action";
import { BookingStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

export type BookingView = {
  id: number;
  dateLabel: string;
  start: string;
  end: string;
  duration: string;
  status: string;
  overdue?: boolean;
  /** Students can cancel until the start time. */
  canCancel: boolean;
  startsInMinutes: number;
};

/** One of the student's bookings, with the next step spelled out. */
export function BookingCard({ booking, highlight = false }: { booking: BookingView; highlight?: boolean }) {
  const { run, isBusy } = useAction();
  const b = booking;

  let step: { icon: React.ReactNode; text: React.ReactNode; tone: string } | null = null;
  if (b.status === "CONFIRMED") {
    step =
      b.startsInMinutes <= 10
        ? { icon: <KeyRound className="size-4" />, text: <>Go to the Bocal now — they will hand you the key.</>, tone: "text-reserved" }
        : { icon: <KeyRound className="size-4" />, text: <>At {b.start}, get the key from the Bocal.</>, tone: "text-muted" };
  } else if (b.status === "ACTIVE") {
    step = b.overdue
      ? { icon: <Undo2 className="size-4" />, text: <>Your time is over. Please return the key to the Bocal now.</>, tone: "text-overdue" }
      : { icon: <Undo2 className="size-4" />, text: <>You have the key. Return it to the Bocal by {b.end}.</>, tone: "text-inuse" };
  }

  return (
    <article className={cn("rounded-2xl border border-line bg-surface-2/60 p-4 transition", highlight && "border-brand/40 bg-brand/[0.04]")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface-3 text-muted">
            <CalendarDays className="size-5" />
          </div>
          <div>
            <p className="font-semibold">
              {b.dateLabel} · {b.start}–{b.end}
            </p>
            <p className="text-sm text-muted">
              {b.duration} · <span className="font-mono text-faint">#{b.id}</span>
            </p>
          </div>
        </div>
        <BookingStatusBadge status={b.status} overdue={b.overdue} />
      </div>
      {step && (
        <p className={cn("mt-3 flex items-center gap-2 rounded-xl bg-surface-3/60 px-3 py-2 text-sm", step.tone)}>
          {step.icon}
          {step.text}
        </p>
      )}
      {b.canCancel && (
        <div className="mt-3 flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            icon={<X className="size-4" />}
            loading={isBusy(`cancel-${b.id}`)}
            onClick={() => {
              if (confirm(`Cancel booking #${b.id} (${b.dateLabel} ${b.start}–${b.end})?`)) run(`cancel-${b.id}`, () => cancelAction(b.id));
            }}
          >
            Cancel booking
          </Button>
        </div>
      )}
    </article>
  );
}
