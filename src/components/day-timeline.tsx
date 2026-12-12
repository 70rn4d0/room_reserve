import { cn } from "@/components/ui/cn";
import type { Interval } from "@/lib/availability";
import { formatMinutes } from "@/lib/time";

export type TimelineBooking = { id: number; start: number; end: number; login: string; status: string; mine?: boolean };

/** A horizontal day bar: open hours, bookings, and a "now" marker. */
export function DayTimeline({
  windows,
  bookings,
  nowMinutes,
  selection,
  className,
}: {
  windows: Interval[];
  bookings: TimelineBooking[];
  nowMinutes: number | null;
  selection?: Interval | null;
  className?: string;
}) {
  const first = Math.min(...windows.map((w) => w.start), ...bookings.map((b) => b.start), 9 * 60);
  const last = Math.max(...windows.map((w) => w.end), ...bookings.map((b) => b.end), 18 * 60);
  const from = Math.floor(first / 60) * 60;
  const to = Math.ceil(last / 60) * 60;
  const span = Math.max(60, to - from);
  const pct = (m: number) => `${((m - from) / span) * 100}%`;
  const width = (a: number, b: number) => `${((b - a) / span) * 100}%`;
  const hours = Array.from({ length: span / 60 + 1 }, (_, i) => from + i * 60);
  const step = span > 12 * 60 ? 2 : 1;

  return (
    <div className={cn("select-none", className)}>
      <div className="relative h-12 overflow-hidden rounded-xl border border-line bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(255,255,255,.025)_6px_12px)]">
        {windows.map((w) => (
          <div key={`w${w.start}`} className="absolute inset-y-0 bg-free/[0.07]" style={{ left: pct(w.start), width: width(w.start, w.end) }} />
        ))}
        {hours.slice(1, -1).map((h) => (
          <div key={h} className="absolute inset-y-0 w-px bg-line/70" style={{ left: pct(h) }} />
        ))}
        {bookings.map((b) => (
          <div
            key={b.id}
            title={`${formatMinutes(b.start)}–${formatMinutes(b.end)} @${b.login}`}
            className={cn(
              "absolute inset-y-1.5 flex items-center overflow-hidden rounded-md border px-1.5 text-[11px] font-medium",
              b.status === "ACTIVE"
                ? "border-inuse/50 bg-inuse/25 text-inuse"
                : b.status === "COMPLETED"
                  ? "border-line bg-surface-3 text-muted"
                  : "border-reserved/45 bg-reserved/20 text-reserved",
              b.mine && "ring-1 ring-brand",
            )}
            style={{ left: pct(b.start), width: width(b.start, b.end) }}
          >
            <span className="truncate">@{b.login}</span>
          </div>
        ))}
        {selection && (
          <div
            className="absolute inset-y-1 rounded-md border-2 border-brand bg-brand/20 shadow-[0_0_20px_rgba(0,186,188,.4)] transition-all"
            style={{ left: pct(selection.start), width: width(selection.start, selection.end) }}
          />
        )}
        {nowMinutes !== null && nowMinutes >= from && nowMinutes <= to && (
          <div className="absolute inset-y-0 w-0.5 bg-overdue shadow-[0_0_8px_rgba(251,113,133,.8)]" style={{ left: pct(nowMinutes) }}>
            <span className="absolute -top-0.5 -left-[3px] size-2 rounded-full bg-overdue" />
          </div>
        )}
      </div>
      <div className="relative mt-1.5 h-4 font-mono text-[10px] text-faint">
        {hours
          .filter((_, i) => i % step === 0)
          .map((h) => (
            <span key={h} className="absolute -translate-x-1/2" style={{ left: pct(h) }}>
              {formatMinutes(h).slice(0, 2)}h
            </span>
          ))}
      </div>
    </div>
  );
}

export function TimelineLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-free/30" /> Open
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-reserved/50" /> Reserved
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-inuse/60" /> Key out
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-0.5 bg-overdue" /> Now
      </span>
    </div>
  );
}
