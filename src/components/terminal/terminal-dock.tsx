"use client";

import { SquareTerminal, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Terminal } from "@/components/terminal/terminal";
import { cn } from "@/components/ui/cn";
import { Kbd } from "@/components/ui/card";

/** The terminal, one shortcut away on every page (Ctrl + `). */
export function TerminalDock({ login, role }: { login: string; role: "STUDENT" | "STAFF" | "ADMIN" }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const onTerminalPage = pathname === "/terminal";

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "`" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setMounted(true);
        setOpen((o) => !o);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (onTerminalPage) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMounted(true);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-label={open ? "Close terminal" : "Open terminal"}
        className={cn(
          "fixed right-4 bottom-20 z-40 flex items-center gap-2 rounded-full border border-brand/40 bg-surface-2/95 py-2.5 pr-4 pl-3 font-mono text-sm text-brand shadow-[0_10px_40px_-10px_rgba(0,186,188,.6)] backdrop-blur transition hover:border-brand hover:bg-surface-3 sm:bottom-6",
          open && "opacity-0 pointer-events-none",
        )}
      >
        <SquareTerminal className="size-4" />
        terminal
        <span className="hidden sm:inline">
          <Kbd>Ctrl `</Kbd>
        </span>
      </button>

      {mounted && (
        <div
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 px-2 pb-2 transition-all duration-300 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[min(760px,calc(100vw-3rem))] sm:px-0 sm:pb-0",
            open ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0",
          )}
          role="dialog"
          aria-label="Terminal"
          aria-hidden={!open}
        >
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-2 right-3 z-10 rounded-md p-1 text-muted hover:bg-surface-3 hover:text-fg"
              aria-label="Close terminal"
            >
              <X className="size-4" />
            </button>
            {open && <FocusOnOpen />}
            <Terminal login={login} role={role} compact className="h-[min(560px,70vh)]" autoFocus />
          </div>
        </div>
      )}
    </>
  );
}

function FocusOnOpen() {
  useEffect(() => {
    const id = requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[aria-label="Terminal command"]')?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
}
