import { Activity, Search, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { AUDIT_LABEL, listAudit } from "@/lib/audit";
import { requirePageUser } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { getOverview, listUsers, USER_FILTERS, type UserFilter } from "@/lib/management";
import { getSettings } from "@/lib/settings";
import { formatDateRelative, formatDateShort, formatTime, toLocal } from "@/lib/time";

export const metadata: Metadata = { title: "Users" };

const FILTER_LABEL: Record<UserFilter, string> = { all: "All", students: "Students", staff: "Staff", suspended: "Suspended", strikes: "With strikes" };
const ROLE_BADGE = { STUDENT: null, STAFF: "Staff", ADMIN: "Admin" } as const;

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

export default async function UsersPage({ searchParams }: PageProps<"/staff/users">) {
  await requirePageUser("STAFF");
  const params = await searchParams;
  const query = one(params.q).slice(0, 40);
  const f = one(params.filter);
  const filter: UserFilter = (USER_FILTERS as readonly string[]).includes(f) ? (f as UserFilter) : "all";
  const now = new Date();
  const tz = env.timeZone;
  const today = toLocal(now, tz).date;
  const when = (d: Date) => `${formatDateRelative(toLocal(d, tz).date, today)} ${formatTime(d, tz)}`;

  const [overview, users, audit, settings] = await Promise.all([getOverview(now), listUsers({ query, filter }, now), listAudit({ take: 15 }), getSettings()]);

  const stats = [
    { label: "Students", value: overview.students, hint: `${overview.staff} staff` },
    { label: "Active this week", value: overview.activeUsers, hint: "booked in the last 7 days" },
    { label: "Bookings (7 days)", value: overview.weekBookings, hint: `${overview.weekNoShows} no-show` },
    { label: "No-show rate", value: `${overview.noShowRate}%`, hint: "last 7 days", warn: overview.noShowRate >= 20 },
    { label: "Suspended now", value: overview.suspended, hint: `${overview.activeStrikes} active strikes`, warn: overview.suspended > 0 },
  ];

  return (
    <>
      <PageHeader title="Users" description="Everyone who signed in with 42. Open a student to see their record, add or remove strikes, or suspend booking access." />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-line bg-surface/80 p-4">
            <p className="text-xs tracking-wide text-muted uppercase">{s.label}</p>
            <p className={cn("mt-1 text-2xl font-semibold tabular-nums", s.warn && "text-overdue")}>{s.value}</p>
            <p className="text-xs text-faint">{s.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
            <form className="relative min-w-48 flex-1" action="/staff/users">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
              <input
                name="q"
                defaultValue={query}
                maxLength={40}
                placeholder="Search a login or name…"
                className="h-9 w-full rounded-lg border border-line bg-surface-2 pr-3 pl-9 text-sm outline-none focus:border-brand"
              />
              {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            </form>
            <nav className="flex flex-wrap gap-1" aria-label="Filter users">
              {USER_FILTERS.map((key) => (
                <Link
                  key={key}
                  href={{ pathname: "/staff/users", query: { ...(query ? { q: query } : {}), ...(key === "all" ? {} : { filter: key }) } }}
                  aria-current={filter === key ? "page" : undefined}
                  className={cn("rounded-lg px-2.5 py-1.5 text-sm text-muted transition hover:bg-surface-2 hover:text-fg", filter === key && "bg-surface-2 text-fg")}
                >
                  {FILTER_LABEL[key]}
                </Link>
              ))}
            </nav>
          </div>

          {users.length === 0 ? (
            <EmptyState icon={<Users className="size-5" />} title="No users match">
              Students appear here after they sign in with 42 once.
            </EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-surface-2/50 text-left text-xs tracking-wider text-muted uppercase">
                  <tr>
                    <th className="px-5 py-3 font-medium">User</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Strikes</th>
                    <th className="px-5 py-3 text-right font-medium">Bookings (30 d)</th>
                    <th className="px-5 py-3 font-medium">Last sign-in</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {users.map((u) => {
                    const suspended = u.suspendedUntil && u.suspendedUntil > now;
                    const strikes = u._count.strikes;
                    return (
                      <tr key={u.id} className="group relative hover:bg-surface-2/40">
                        <td className="px-5 py-3">
                          <Link href={`/staff/users/${u.login}`} className="flex items-center gap-3 after:absolute after:inset-0">
                            <Avatar login={u.login} src={u.avatarUrl} size="sm" />
                            <span className="min-w-0">
                              <span className="flex items-center gap-2 font-medium whitespace-nowrap group-hover:text-brand">
                                @{u.login}
                                {ROLE_BADGE[u.role] && <Badge tone="inuse">{ROLE_BADGE[u.role]}</Badge>}
                              </span>
                              <span className="block truncate text-xs text-muted">{u.displayName}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-5 py-3">
                          {suspended ? (
                            <Badge tone="overdue" dot>
                              Suspended · {formatDateShort(toLocal(u.suspendedUntil!, tz).date)}
                            </Badge>
                          ) : (
                            <Badge tone="free" dot>
                              Can book
                            </Badge>
                          )}
                        </td>
                        <td className={cn("px-5 py-3 text-right font-mono", strikes === 0 ? "text-faint" : strikes + 1 >= settings.strikesToSuspend ? "text-overdue" : "text-reserved")}>
                          {strikes}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-muted">{u._count.bookings}</td>
                        <td className="px-5 py-3 whitespace-nowrap text-muted">{when(u.lastLoginAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="h-fit">
          <CardHeader title="Recent activity" icon={<Activity className="size-4" />} description="Management actions, newest first. This list can't be edited." />
          {audit.length === 0 ? (
            <EmptyState title="Nothing yet" />
          ) : (
            <ol className="divide-y divide-line">
              {audit.map((e) => (
                <li key={e.id} className="px-5 py-3 text-sm">
                  <p className="flex items-center justify-between gap-2">
                    <span className="font-medium">{AUDIT_LABEL[e.action]}</span>
                    <span className="shrink-0 text-xs text-faint">{when(e.at)}</span>
                  </p>
                  <p className="mt-0.5 text-muted">
                    {e.target && (
                      <Link href={`/staff/users/${e.target.login}`} className="text-brand hover:underline">
                        @{e.target.login}
                      </Link>
                    )}
                    {e.target && " · "}
                    {e.detail}
                  </p>
                  <p className="text-xs text-faint">{e.actor ? `by @${e.actor.login}` : "automatic"}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}
