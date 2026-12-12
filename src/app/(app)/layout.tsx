import { AppHeader, MobileTabBar } from "@/components/app-nav";
import { AutoRefresh } from "@/components/auto-refresh";
import { TerminalDock } from "@/components/terminal/terminal-dock";
import { Toaster } from "@/components/toaster";
import { requirePageUser } from "@/lib/auth/guard";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requirePageUser();
  return (
    <Toaster>
      <AppHeader login={user.login} avatarUrl={user.avatarUrl} role={user.role} />
      <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-32 sm:px-6 sm:pt-8 md:pb-16">{children}</main>
      <MobileTabBar />
      <TerminalDock login={user.login} role={user.role} />
      <AutoRefresh />
    </Toaster>
  );
}
