import type { Metadata } from "next";
import { Terminal } from "@/components/terminal/terminal";
import { Kbd } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Terminal" };

export default async function TerminalPage() {
  const user = await requirePageUser();
  return (
    <div className="flex h-[calc(100dvh-11rem)] min-h-[420px] flex-col gap-3 md:h-[calc(100dvh-8rem)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Terminal</h1>
        <p className="hidden items-center gap-2 text-xs text-muted sm:flex">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> history <Kbd>Tab</Kbd> complete <Kbd>Ctrl L</Kbd> clear
        </p>
      </div>
      <Terminal login={user.login} role={user.role} className="flex-1" />
    </div>
  );
}
