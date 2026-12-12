import { Lock, LockOpen, ScrollText } from "lucide-react";
import type { Metadata } from "next";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { getKeyLog } from "@/lib/key/service";
import { formatDateRelative, formatTime, toLocal } from "@/lib/time";

export const metadata: Metadata = { title: "Key log" };

export default async function KeyLogPage() {
  await requirePageUser("STAFF");
  const tz = env.timeZone;
  const today = toLocal(new Date(), tz).date;
  const log = await getKeyLog(200);

  return (
    <>
      <PageHeader title="Key log" description="Every key movement, in order. This log is append-only: entries can never be edited or deleted." />
      <Card className="overflow-hidden">
        {log.length === 0 ? (
          <EmptyState icon={<ScrollText className="size-5" />} title="No key movements yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-surface-2/50 text-left text-xs tracking-wider text-muted uppercase">
                <tr>
                  <th className="px-5 py-3 font-medium">When</th>
                  <th className="px-5 py-3 font-medium">Action</th>
                  <th className="px-5 py-3 font-medium">Student</th>
                  <th className="px-5 py-3 font-medium">Staff</th>
                  <th className="px-5 py-3 font-medium">Booking</th>
                  <th className="px-5 py-3 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {log.map((e) => (
                  <tr key={e.id} className="hover:bg-surface-2/40">
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span className="text-muted">{formatDateRelative(toLocal(e.at, tz).date, today)}</span> <span className="font-mono">{formatTime(e.at, tz)}</span>
                    </td>
                    <td className="px-5 py-3">
                      {e.action === "LOCKED" ? (
                        <Badge tone="inuse">
                          <Lock className="size-3" /> Locked
                        </Badge>
                      ) : e.action === "UNLOCKED" ? (
                        <Badge tone="free">
                          <LockOpen className="size-3" /> Unlocked
                        </Badge>
                      ) : (
                        <Badge tone="overdue">{e.action.toLowerCase()}</Badge>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {e.student ? (
                        <span className="flex items-center gap-2">
                          <Avatar login={e.student.login} size="xs" />@{e.student.login}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-5 py-3 text-muted">@{e.staff.login}</td>
                    <td className="px-5 py-3 font-mono text-muted">{e.bookingId ? `#${e.bookingId}` : "—"}</td>
                    <td className={e.note?.includes("late") ? "px-5 py-3 text-overdue" : "px-5 py-3 text-muted"}>{e.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
