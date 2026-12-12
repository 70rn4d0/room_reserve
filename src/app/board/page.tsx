import { timingSafeEqual } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/app-nav";
import { AutoRefresh } from "@/components/auto-refresh";
import { StatusHero } from "@/components/status-hero";
import { env } from "@/lib/env";
import { getRoomStatus } from "@/lib/status";
import { formatDateShort, formatTime, toLocal } from "@/lib/time";

export const metadata: Metadata = { title: "Status board", robots: { index: false, follow: false } };

function tokenOk(given: unknown): boolean {
  const expected = process.env.BOARD_TOKEN;
  // A short token is too easy to guess: the board stays off until BOARD_TOKEN has 24+ characters.
  if (!expected || expected.length < 24 || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Full-screen status for a TV near the room: /board?token=BOARD_TOKEN.
 * No sign-in, so it is disabled unless BOARD_TOKEN is set, and it only shows logins.
 */
export default async function BoardPage({ searchParams }: PageProps<"/board">) {
  if (!tokenOk((await searchParams).token)) notFound();
  const now = new Date();
  const status = await getRoomStatus(now);
  const local = toLocal(now, env.timeZone);

  return (
    <main className="flex min-h-dvh flex-col gap-8 p-8 sm:p-12">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3 text-xl font-semibold">
          <Logo className="size-10" />
          <span>
            room<span className="text-brand">·</span>reserve
          </span>
        </div>
        <div className="text-right">
          <p className="font-mono text-4xl font-semibold">{formatTime(now, env.timeZone)}</p>
          <p className="text-muted">{formatDateShort(local.date)}</p>
        </div>
      </header>
      <div className="flex flex-1 items-center">
        <div className="w-full">
          <StatusHero status={status} large />
        </div>
      </div>
      <footer className="text-center text-muted">Book from your phone at {env.appUrl.replace(/^https?:\/\//, "")} — or type <span className="font-mono text-brand">book</span> in the terminal.</footer>
      <AutoRefresh seconds={15} />
    </main>
  );
}
