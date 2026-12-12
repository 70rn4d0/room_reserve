"use client";

import { Ban, Lock, LockOpen, UserX } from "lucide-react";
import { cancelAction, lockKeyAction, noShowAction, unlockKeyAction } from "@/app/actions";
import { useAction } from "@/components/use-action";
import { Avatar } from "@/components/ui/avatar";
import { BookingStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

export type DeskRow = {
  id: number;
  login: string;
  displayName: string;
  avatarUrl: string | null;
  start: string;
  end: string;
  status: string;
  overdue: boolean;
  canLock: boolean;
  lockHint: string | null;
  canNoShow: boolean;
  isNow: boolean;
};

export type DeskKey = {
  status: "AT_BOCAL" | "WITH_STUDENT" | "LOST";
  holder: { login: string; displayName: string; avatarUrl: string | null } | null;
  since: string | null;
  due: string | null;
  overdueMinutes: number;
};

export function KeyPanel({ keyState }: { keyState: DeskKey }) {
  const { run, isBusy } = useAction();
  const out = keyState.status === "WITH_STUDENT" && keyState.holder;
  const overdue = keyState.overdueMinutes > 0;

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-3xl border p-6",
        out ? (overdue ? "border-overdue/40 bg-overdue/[0.06]" : "border-inuse/40 bg-inuse/[0.06]") : "border-free/30 bg-free/[0.05]",
      )}
    >
      <p className="text-xs font-medium tracking-wider text-muted uppercase">Room key</p>
      {out ? (
        <>
          <div className="mt-4 flex items-center gap-4">
            <Avatar login={keyState.holder!.login} src={keyState.holder!.avatarUrl} size="xl" />
            <div>
              <p className={cn("flex items-center gap-2 text-sm font-medium", overdue ? "text-overdue" : "text-inuse")}>
                <Lock className="size-4" /> Locked to
              </p>
              <p className="text-2xl font-semibold">@{keyState.holder!.login}</p>
              <p className="text-sm text-muted">{keyState.holder!.displayName}</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-surface-2/70 p-3">
              <dt className="text-xs text-muted">Since</dt>
              <dd className="font-mono text-lg">{keyState.since}</dd>
            </div>
            <div className={cn("rounded-xl bg-surface-2/70 p-3", overdue && "text-overdue")}>
              <dt className="text-xs text-muted">Due back</dt>
              <dd className="font-mono text-lg">
                {keyState.due}
                {overdue && <span className="ml-2 text-xs">+{keyState.overdueMinutes} min</span>}
              </dd>
            </div>
          </dl>
          <Button
            variant="success"
            size="lg"
            className="mt-5 w-full"
            icon={<LockOpen className="size-5" />}
            loading={isBusy("unlock")}
            onClick={() => run("unlock", () => unlockKeyAction())}
          >
            Key returned — unlock
          </Button>
        </>
      ) : keyState.status === "LOST" ? (
        <p className="mt-4 text-2xl font-semibold text-overdue">Key marked as lost</p>
      ) : (
        <>
          <p className="mt-4 flex items-center gap-2 text-2xl font-semibold text-free">
            <LockOpen className="size-6" /> At the Bocal
          </p>
          <p className="mt-2 text-sm text-muted">Hand the key over with the Lock button next to the student&apos;s booking, after checking their face matches their 42 photo.</p>
        </>
      )}
    </div>
  );
}

export function DeskQueue({ rows, keyOut }: { rows: DeskRow[]; keyOut: boolean }) {
  const { run, isBusy } = useAction();
  if (!rows.length) return <p className="px-5 py-10 text-center text-sm text-muted">No bookings today.</p>;

  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className={cn("flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center", r.isNow && "bg-brand/[0.04]")}>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar login={r.login} src={r.avatarUrl} size="md" />
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-medium">
                @{r.login}
                {r.isNow && <span className="rounded bg-brand/15 px-1.5 text-[10px] font-semibold tracking-wider text-brand uppercase">now</span>}
              </p>
              <p className="truncate text-sm text-muted">
                <span className="font-mono">
                  {r.start}–{r.end}
                </span>{" "}
                · {r.displayName} · <span className="font-mono text-faint">#{r.id}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <BookingStatusBadge status={r.status} overdue={r.overdue} />
            {r.status === "CONFIRMED" && (
              <>
                <Button
                  size="sm"
                  icon={<Lock className="size-4" />}
                  disabled={!r.canLock || keyOut}
                  title={keyOut ? "The key is out. Unlock it first." : (r.lockHint ?? undefined)}
                  loading={isBusy(`lock-${r.id}`)}
                  onClick={() => run(`lock-${r.id}`, () => lockKeyAction(r.id))}
                >
                  Lock key
                </Button>
                {r.canNoShow && (
                  <Button size="sm" variant="ghost" icon={<UserX className="size-4" />} loading={isBusy(`ns-${r.id}`)} onClick={() => run(`ns-${r.id}`, () => noShowAction(r.id))}>
                    No-show
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Ban className="size-4" />}
                  loading={isBusy(`cancel-${r.id}`)}
                  onClick={() => {
                    if (confirm(`Cancel @${r.login}'s booking ${r.start}–${r.end}?`)) run(`cancel-${r.id}`, () => cancelAction(r.id));
                  }}
                  aria-label="Cancel booking"
                />
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
