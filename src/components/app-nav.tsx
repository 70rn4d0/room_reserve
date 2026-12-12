"use client";

import { CalendarPlus, ClipboardList, Clock3, Home, KeyRound, LogOut, ScrollText, Settings2, SquareTerminal, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";

type Role = "STUDENT" | "STAFF" | "ADMIN";
type Item = { href: string; label: string; icon: typeof Home; role?: Role };

const MAIN: Item[] = [
  { href: "/", label: "Home", icon: Home },
  { href: "/book", label: "Book", icon: CalendarPlus },
  { href: "/bookings", label: "My bookings", icon: ClipboardList },
  { href: "/terminal", label: "Terminal", icon: SquareTerminal },
];

const STAFF: Item[] = [
  { href: "/staff", label: "Bocal desk", icon: KeyRound, role: "STAFF" },
  { href: "/staff/hours", label: "Hours", icon: Clock3, role: "STAFF" },
  { href: "/staff/log", label: "Key log", icon: ScrollText, role: "STAFF" },
  { href: "/staff/users", label: "Users", icon: Users, role: "STAFF" },
  { href: "/staff/rules", label: "Rules", icon: Settings2, role: "ADMIN" },
];

const rank = { STUDENT: 0, STAFF: 1, ADMIN: 2 } as const;

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || (href !== "/staff" && pathname.startsWith(`${href}/`));
}

export function AppHeader({ login, avatarUrl, role }: { login: string; avatarUrl: string | null; role: Role }) {
  const pathname = usePathname();
  const staffItems = STAFF.filter((i) => rank[role] >= rank[i.role ?? "STUDENT"]);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <Logo />
          <span className="hidden sm:inline">
            room<span className="text-brand">·</span>reserve
          </span>
        </Link>

        <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Main">
          {MAIN.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm whitespace-nowrap text-muted transition hover:bg-surface-2 hover:text-fg",
                isActive(pathname, item.href) && "bg-surface-2 text-fg",
              )}
            >
              <item.icon className="size-4" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <div className="flex items-center gap-2.5">
            <Avatar login={login} src={avatarUrl} size="sm" />
            <div className="hidden leading-tight lg:block">
              <p className="text-sm font-medium">@{login}</p>
              <p className="text-xs text-muted">{role === "STUDENT" ? "1337 Benguerir" : role === "ADMIN" ? "Admin" : "Bocal staff"}</p>
            </div>
          </div>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="rounded-lg p-2 text-muted transition hover:bg-surface-2 hover:text-fg" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>

      {/* Staff tools get their own row, so the main menu stays short and readable. */}
      {staffItems.length > 0 && (
        <div className="border-t border-line bg-surface/40">
          <nav className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-3 py-1.5 sm:px-6" aria-label="Staff">
            <span className="mr-2 hidden shrink-0 font-mono text-[11px] tracking-wider text-faint uppercase sm:inline">{role === "ADMIN" ? "Admin" : "Bocal"}</span>
            {staffItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive(pathname, item.href) ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap text-brand/80 transition hover:bg-surface-2 hover:text-brand sm:text-sm",
                  isActive(pathname, item.href) && "bg-surface-2 text-brand",
                )}
              >
                <item.icon className="size-3.5 sm:size-4" />
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      )}
    </header>
  );
}

/** Bottom tab bar on phones — the main student actions within thumb reach. */
export function MobileTabBar() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label="Main">
      {MAIN.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive(pathname, item.href) ? "page" : undefined}
          className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] text-muted", isActive(pathname, item.href) && "text-brand")}
        >
          <item.icon className="size-5" />
          {item.label === "My bookings" ? "Bookings" : item.label}
        </Link>
      ))}
    </nav>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("grid size-8 place-items-center rounded-lg bg-brand text-brand-ink shadow-[0_0_24px_-4px_rgba(0,186,188,.7)]", className)} aria-hidden>
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="8" cy="12" r="4" />
        <path d="M12 12h9M18 12v3M21 12v2" />
      </svg>
    </span>
  );
}
