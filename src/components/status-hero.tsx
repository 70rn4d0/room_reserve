"use client";

import { CalendarClock, DoorClosed, DoorOpen, KeyRound, Moon, TriangleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import type { RoomState, RoomStatus } from "@/lib/status";
import { formatDuration } from "@/lib/time";

const LOOK: Record<RoomState, { title: string; color: string; ring: string; glow: string; icon: ReactNode }> = {
  FREE: { title: "Room is free", color: "text-free", ring: "border-free/30", glow: "from-free/15", icon: <DoorOpen className="size-6" /> },
  RESERVED: { title: "Reserved", color: "text-reserved", ring: "border-reserved/30", glow: "from-reserved/15", icon: <CalendarClock className="size-6" /> },
  IN_USE: { title: "In use", color: "text-inuse", ring: "border-inuse/35", glow: "from-inuse/15", icon: <KeyRound className="size-6" /> },
  OVERDUE: { title: "Key overdue", color: "text-overdue", ring: "border-overdue/40", glow: "from-overdue/15", icon: <TriangleAlert className="size-6" /> },
  CLOSED: { title: "Closed now", color: "text-closed", ring: "border-line", glow: "from-white/5", icon: <Moon className="size-6" /> },
  KEY_LOST: { title: "Key lost", color: "text-overdue", ring: "border-overdue/40", glow: "from-overdue/15", icon: <DoorClosed className="size-6" /> },
};

/** Server time minus client time, so countdowns are right even if the device clock is off. */
function useNow(serverNowIso: string, tickMs = 15_000) {
  const [skew] = useState(() => new Date(serverNowIso).getTime() - Date.now());
  const [now, setNow] = useState(() => new Date(serverNowIso));
  useEffect(() => {
    const id = setInterval(() => setNow(new Date(Date.now() + skew)), tickMs);
    return () => clearInterval(id);
  }, [skew, tickMs]);
  return now;
}

export function StatusHero({ status, viewerLogin, large = false }: { status: RoomStatus; viewerLogin?: string; large?: boolean }) {
  const now = useNow(status.now);
  const look = LOOK[status.state];
  const isMe = viewerLogin && status.person?.login === viewerLogin;

  const since = status.since ? new Date(status.since).getTime() : 0;
  const until = status.until ? new Date(status.until).getTime() : 0;
  const minutesLeft = until ? Math.ceil((until - now.getTime()) / 60_000) : 0;
  const progress = since && until && until > since ? Math.min(1, Math.max(0, (now.getTime() - since) / (until - since))) : 0;

  let subtitle: ReactNode = null;
  switch (status.state) {
    case "FREE":
      subtitle = "The key is at the Bocal. Book a slot and pick it up.";
      break;
    case "CLOSED":
      subtitle = "Outside opening hours. You can still book a slot for later.";
      break;
    case "RESERVED":
      subtitle = isMe ? (
        <>Your booking. Go to the Bocal now to get the key.</>
      ) : (
        <>
          Booked {status.sinceLabel}–{status.untilLabel} · waiting for the key to be picked up
        </>
      );
      break;
    case "IN_USE":
      subtitle = (
        <>
          Key picked up at {status.sinceLabel} · due back <strong className="text-fg">{status.untilLabel}</strong>
        </>
      );
      break;
    case "OVERDUE":
      subtitle = (
        <>
          Due back at {status.untilLabel} — <strong>{formatDuration(Math.max(1, Math.floor((now.getTime() - until) / 60_000)))} late</strong>
          {isMe && ". Please return the key to the Bocal now."}
        </>
      );
      break;
    case "KEY_LOST":
      subtitle = "Bookings are paused until the key is found. Ask the Bocal.";
      break;
  }

  return (
    <section
      className={cn("relative overflow-hidden rounded-3xl border bg-surface/80 p-6 sm:p-8", look.ring, large && "sm:p-12")}
      aria-label={`Room status: ${look.title}`}
    >
      <div className={cn("pointer-events-none absolute inset-0 bg-gradient-to-br to-transparent to-60%", look.glow)} />
      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className={cn("size-2 rounded-full bg-current animate-pulse-dot", look.color)} />
            {status.roomName}
            {status.roomLocation && <span className="text-faint">· {status.roomLocation}</span>}
          </p>
          <h2 className={cn("mt-2 flex items-center gap-3 font-semibold tracking-tight", look.color, large ? "text-5xl sm:text-7xl" : "text-3xl sm:text-4xl")}>
            {look.icon}
            {look.title}
          </h2>
          <p className={cn("mt-2 text-muted", large && "text-xl")}>{subtitle}</p>
        </div>

        {status.person && (
          <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-line bg-surface-2/70 p-4 pr-6">
            <Avatar login={status.person.login} src={status.person.avatarUrl} size={large ? "xl" : "lg"} />
            <div>
              <p className="text-xs tracking-wider text-muted uppercase">{status.state === "RESERVED" ? "Booked by" : "🔑 Key with"}</p>
              <p className={cn("font-semibold", large ? "text-3xl" : "text-xl")}>
                @{status.person.login}
                {isMe && <span className="ml-2 text-sm font-normal text-brand">(you)</span>}
              </p>
              {(status.state === "IN_USE" || status.state === "RESERVED") && minutesLeft > 0 && (
                <p className="text-sm text-muted">{status.state === "IN_USE" ? `${formatDuration(minutesLeft)} left` : `ends ${status.untilLabel}`}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {status.state === "IN_USE" && (
        <div className="relative mt-6 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div className="h-full rounded-full bg-inuse transition-[width] duration-1000" style={{ width: `${progress * 100}%` }} />
        </div>
      )}

      {status.next && (
        <p className="relative mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm text-muted">
          <span className="text-faint">Next</span>
          <span className="text-fg">
            {status.next.label}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Avatar login={status.next.person.login} src={status.next.person.avatarUrl} size="xs" />@{status.next.person.login}
          </span>
        </p>
      )}
    </section>
  );
}
