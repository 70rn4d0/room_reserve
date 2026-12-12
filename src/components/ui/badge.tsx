import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export type BadgeTone = "free" | "reserved" | "inuse" | "overdue" | "closed" | "neutral";

const tones: Record<BadgeTone, string> = {
  free: "text-free bg-free/10 border-free/25",
  reserved: "text-reserved bg-reserved/10 border-reserved/25",
  inuse: "text-inuse bg-inuse/10 border-inuse/30",
  overdue: "text-overdue bg-overdue/10 border-overdue/30",
  closed: "text-muted bg-surface-2 border-line",
  neutral: "text-fg bg-surface-2 border-line",
};

export function Badge({ tone = "neutral", children, dot, className }: { tone?: BadgeTone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full whitespace-nowrap border px-2.5 py-0.5 text-xs font-medium", tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const STATUS_BADGE: Record<string, { tone: BadgeTone; label: string }> = {
  CONFIRMED: { tone: "reserved", label: "Reserved" },
  ACTIVE: { tone: "inuse", label: "Key out" },
  COMPLETED: { tone: "free", label: "Completed" },
  CANCELLED: { tone: "closed", label: "Cancelled" },
  NO_SHOW: { tone: "overdue", label: "No-show" },
};

export function BookingStatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <Badge tone="overdue" dot>Overdue</Badge>;
  const b = STATUS_BADGE[status] ?? { tone: "neutral" as const, label: status };
  return (
    <Badge tone={b.tone} dot>
      {b.label}
    </Badge>
  );
}
