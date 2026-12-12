import { ListChecks, SquareTerminal } from "lucide-react";
import type { Metadata } from "next";
import { DeskQueue, KeyPanel, type DeskKey, type DeskRow } from "@/components/staff/desk";
import { Card, CardHeader, Kbd, PageHeader } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { listBookingsOfDay } from "@/lib/booking/service";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getMainRoom } from "@/lib/rooms";
import { getSettings } from "@/lib/settings";
import { formatDateShort, formatTime, toLocal } from "@/lib/time";

export const metadata: Metadata = { title: "Bocal desk" };

export default async function StaffDeskPage() {
  await requirePageUser("STAFF");
  const now = new Date();
  const tz = env.timeZone;
  const local = toLocal(now, tz);
  const room = await getMainRoom();
  const [settings, rows, key] = await Promise.all([
    getSettings(),
    listBookingsOfDay(local.date),
    db.roomKey.findFirst({
      where: { roomId: room.id },
      orderBy: { label: "asc" },
      include: { holder: { select: { login: true, displayName: true, avatarUrl: true } }, booking: true },
    }),
  ]);

  const due = key?.booking?.endAt ?? null;
  const keyState: DeskKey = {
    status: key?.status ?? "AT_BOCAL",
    holder: key?.holder ?? null,
    since: key?.heldSince ? formatTime(key.heldSince, tz) : null,
    due: due ? formatTime(due, tz) : null,
    overdueMinutes: due && now > due ? Math.floor((now.getTime() - due.getTime()) / 60_000) : 0,
  };

  const early = settings.pickupEarlyMinutes * 60_000;
  const desk: DeskRow[] = rows
    .filter((b) => b.status !== "CANCELLED")
    .map((b) => {
      const pickupFrom = new Date(b.startAt.getTime() - early);
      const canLock = b.status === "CONFIRMED" && now >= pickupFrom && now < b.endAt;
      return {
        id: b.id,
        login: b.user.login,
        displayName: b.user.displayName,
        avatarUrl: b.user.avatarUrl,
        start: formatTime(b.startAt, tz),
        end: formatTime(b.endAt, tz),
        status: b.status,
        overdue: b.status === "ACTIVE" && now > b.endAt,
        canLock,
        lockHint: canLock ? null : now < pickupFrom ? `Available from ${formatTime(pickupFrom, tz)}` : "This booking has ended",
        canNoShow: b.status === "CONFIRMED" && now >= b.startAt,
        isNow: now >= pickupFrom && now < b.endAt && (b.status === "CONFIRMED" || b.status === "ACTIVE"),
      };
    });
  const cancelled = rows.length - desk.length;

  return (
    <>
      <PageHeader title="Bocal desk" description={`${formatDateShort(local.date)} — hand over the key, take it back, keep the room moving.`} />
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="space-y-6">
          <KeyPanel keyState={keyState} />
          <Card className="p-5 text-sm text-muted">
            <p className="flex items-center gap-2 font-medium text-fg">
              <SquareTerminal className="size-4 text-brand" /> Faster from the terminal
            </p>
            <p className="mt-2 font-mono text-xs leading-6">
              <span className="text-brand">key lock</span> jdoe
              <br />
              <span className="text-brand">key unlock</span>
              <br />
              <span className="text-brand">today</span>
            </p>
            <p className="mt-2 text-xs">
              Open it anywhere with <Kbd>Ctrl `</Kbd>
            </p>
          </Card>
        </div>
        <Card>
          <CardHeader
            title="Today's bookings"
            icon={<ListChecks className="size-4" />}
            description={`${desk.length} booking${desk.length === 1 ? "" : "s"}${cancelled ? ` · ${cancelled} cancelled` : ""} · key can be given ${settings.pickupEarlyMinutes} min early`}
          />
          <DeskQueue rows={desk} keyOut={keyState.status === "WITH_STUDENT"} />
        </Card>
      </div>
    </>
  );
}
