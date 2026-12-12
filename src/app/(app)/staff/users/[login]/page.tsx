import { ArrowLeft, CalendarDays, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RemoveStrikeButton, UserActions } from "@/components/staff/user-actions";
import { Avatar } from "@/components/ui/avatar";
import { Badge, BookingStatusBadge } from "@/components/ui/badge";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { AUDIT_LABEL, listAudit } from "@/lib/audit";
import { hasRole, requirePageUser } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { getUserDetail, LoginSchema } from "@/lib/management";
import { getSettings } from "@/lib/settings";
import { MAX_SUSPENSION_DAYS } from "@/lib/settings-defaults";
import { STRIKE_LABEL } from "@/lib/strikes";
import { formatDateRelative, formatDateShort, formatTime, toLocal } from "@/lib/time";

export async function generateMetadata({ params }: PageProps<"/staff/users/[login]">): Promise<Metadata> {
  const { login } = await params;
  return { title: `@${decodeURIComponent(login).slice(0, 20)}` };
}

const ROLE_NAME = { STUDENT: "Student", STAFF: "Bocal staff", ADMIN: "Admin" } as const;

export default async function UserPage({ params }: PageProps<"/staff/users/[login]">) {
  const me = await requirePageUser("STAFF");
  const parsed = LoginSchema.safeParse(decodeURIComponent((await params).login));
  if (!parsed.success) notFound();
  const now = new Date();
  const detail = await getUserDetail(parsed.data, now).catch(() => null);
  if (!detail) notFound();
  const { user, strikes, bookings, counts, activeStrikes } = detail;
  const [audit, settings] = await Promise.all([listAudit({ targetId: user.id, take: 10 }), getSettings()]);

  const tz = env.timeZone;
  const today = toLocal(now, tz).date;
  const when = (d: Date) => `${formatDateRelative(toLocal(d, tz).date, today)} ${formatTime(d, tz)}`;
  const suspended = user.suspendedUntil && user.suspendedUntil > now;
  const canManage = user.id !== me.id && (user.role === "STUDENT" || hasRole(me, "ADMIN"));
  const limit = settings.strikesToSuspend;

  const numbers = [
    { label: "Completed", value: counts.COMPLETED ?? 0, tone: "text-free" },
    { label: "No-shows", value: counts.NO_SHOW ?? 0, tone: (counts.NO_SHOW ?? 0) > 0 ? "text-overdue" : "" },
    { label: "Cancelled", value: counts.CANCELLED ?? 0, tone: "text-muted" },
    { label: "Upcoming", value: (counts.CONFIRMED ?? 0) + (counts.ACTIVE ?? 0), tone: "text-brand" },
  ];

  return (
    <>
      <Link href="/staff/users" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> All users
      </Link>

      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar login={user.login} src={user.avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            @{user.login}
            <Badge tone={user.role === "STUDENT" ? "neutral" : "inuse"}>{ROLE_NAME[user.role]}</Badge>
            {suspended ? (
              <Badge tone="overdue" dot>
                Suspended until {formatDateShort(toLocal(user.suspendedUntil!, tz).date)}
              </Badge>
            ) : (
              <Badge tone="free" dot>
                Can book
              </Badge>
            )}
          </h1>
          <p className="text-muted">
            {user.displayName} · last sign-in {when(user.lastLoginAt)} · joined {formatDateShort(toLocal(user.createdAt, tz).date)}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-6">
          <Card>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-line">
              {numbers.map((n) => (
                <div key={n.label} className="bg-surface p-4">
                  <p className="text-xs tracking-wide text-muted uppercase">{n.label}</p>
                  <p className={cn("mt-1 text-2xl font-semibold tabular-nums", n.tone)}>{n.value}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Manage" />
            <UserActions
              login={user.login}
              role={user.role}
              suspendedLabel={suspended ? when(user.suspendedUntil!) : null}
              canManage={canManage}
              isAdmin={hasRole(me, "ADMIN")}
              maxSuspensionDays={MAX_SUSPENSION_DAYS}
            />
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Strikes"
              icon={<ShieldAlert className="size-4" />}
              description={
                <>
                  <span className={cn(activeStrikes > 0 && (activeStrikes + 1 >= limit && limit > 0 ? "text-overdue" : "text-reserved"))}>{activeStrikes} active</span>
                  {limit > 0 ? ` · suspension at ${limit} · strikes expire after ${settings.strikeExpiryDays} days` : " · automatic suspension is off"}
                </>
              }
            />
            {strikes.length === 0 ? (
              <EmptyState title="No strikes">A clean record.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {strikes.map((s) => {
                  const active = !s.removedAt && s.expiresAt > now;
                  return (
                    <li key={s.id} className={cn("flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm", !active && "opacity-60")}>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-faint">#{s.id}</span>
                          <span className="font-medium">{STRIKE_LABEL[s.reason]}</span>
                          {s.bookingId && <span className="font-mono text-xs text-muted">booking #{s.bookingId}</span>}
                          {active ? (
                            <Badge tone="reserved">Active until {formatDateShort(toLocal(s.expiresAt, tz).date)}</Badge>
                          ) : s.removedAt ? (
                            <Badge tone="closed">Removed</Badge>
                          ) : (
                            <Badge tone="closed">Expired</Badge>
                          )}
                        </p>
                        <p className="mt-0.5 text-muted">
                          {when(s.createdAt)} · {s.createdBy ? `by @${s.createdBy.login}` : "automatic"}
                          {s.note && ` · ${s.note}`}
                        </p>
                        {s.removedAt && (
                          <p className="text-xs text-muted">
                            Removed by @{s.removedBy?.login ?? "?"} {when(s.removedAt)}
                            {s.removedNote && ` — ${s.removedNote}`}
                          </p>
                        )}
                      </div>
                      {active && canManage && <RemoveStrikeButton id={s.id} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Recent bookings" icon={<CalendarDays className="size-4" />} />
            {bookings.length === 0 ? (
              <EmptyState title="No bookings yet" />
            ) : (
              <ul className="divide-y divide-line">
                {bookings.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <span>
                      <span className="mr-2 font-mono text-xs text-faint">#{b.id}</span>
                      {formatDateRelative(toLocal(b.startAt, tz).date, today)} · {formatTime(b.startAt, tz)}–{formatTime(b.endAt, tz)}
                      {b.cancelReason && <span className="text-muted"> · {b.cancelReason}</span>}
                    </span>
                    <BookingStatusBadge status={b.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {audit.length > 0 && (
            <Card>
              <CardHeader title="History" description="Management actions on this account" />
              <ol className="divide-y divide-line">
                {audit.map((e) => (
                  <li key={e.id} className="flex flex-wrap justify-between gap-x-4 px-5 py-2.5 text-sm">
                    <span>
                      <span className="font-medium">{AUDIT_LABEL[e.action]}</span>
                      <span className="text-muted"> · {e.detail}</span>
                    </span>
                    <span className="text-xs text-faint">
                      {when(e.at)} · {e.actor ? `@${e.actor.login}` : "automatic"}
                    </span>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
