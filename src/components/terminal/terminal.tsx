"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/components/ui/cn";
import { COMMANDS, type Line, type TerminalResponse, type Tone } from "@/lib/terminal/types";

type NewEntry = { kind: "input"; text: string } | { kind: "output"; lines: Line[] } | { kind: "banner" };
type Entry = NewEntry & { id: number };

const TONE: Record<Tone, string> = {
  default: "text-fg",
  muted: "text-muted",
  success: "text-free",
  error: "text-overdue",
  warn: "text-reserved",
  accent: "text-brand",
  heading: "text-fg font-semibold",
};

const SUBCOMMANDS: Record<string, string[]> = {
  key: ["lock", "unlock", "log"],
  book: ["today", "tomorrow", "mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  slots: ["today", "tomorrow", "mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  role: [],
  help: COMMANDS.map((c) => c.name.split(" ")[0]).filter((v, i, a) => a.indexOf(v) === i),
};

const MAX_HISTORY = 100;

type Props = {
  login: string;
  role: "STUDENT" | "STAFF" | "ADMIN";
  className?: string;
  autoFocus?: boolean;
  /** Smaller chrome for the slide-up dock. */
  compact?: boolean;
};

export function Terminal({ login, role, className, autoFocus = true, compact = false }: Props) {
  const router = useRouter();
  const [entries, setEntries] = useState<Entry[]>([{ id: 0, kind: "banner" }]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const historyRef = useRef<string[]>([]);
  const cursorRef = useRef<number>(-1);
  const draftRef = useRef("");
  const idRef = useRef(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const storageKey = `rr-history:${login}`;

  const available = COMMANDS.filter((c) => c.group === "student" || (c.group === "staff" && role !== "STUDENT") || (c.group === "admin" && role === "ADMIN"));
  const names = Array.from(new Set(available.map((c) => c.name.split(" ")[0])));
  const suggestions = role === "STUDENT" ? ["status", "slots", "book 14:00 30m", "bookings", "help"] : ["status", "today", "key lock ", "key unlock", "help"];

  useEffect(() => {
    try {
      historyRef.current = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    } catch {
      historyRef.current = [];
    }
  }, [storageKey]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [entries, busy]);

  const push = useCallback((entry: NewEntry) => {
    setEntries((e) => [...e, { ...entry, id: idRef.current++ }]);
  }, []);

  const execute = useCallback(
    async (raw: string) => {
      const line = raw.trim();
      push({ kind: "input", text: raw });
      setValue("");
      cursorRef.current = -1;
      if (!line) return;

      const h = historyRef.current.filter((x) => x !== line);
      historyRef.current = [line, ...h].slice(0, MAX_HISTORY);
      localStorage.setItem(storageKey, JSON.stringify(historyRef.current));

      if (line === "clear" || line === "cls") {
        setEntries([]);
        return;
      }

      setBusy(true);
      try {
        const res = await fetch("/api/terminal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ line }),
        });
        const body = (await res.json()) as TerminalResponse | { error: string };
        if ("error" in body) push({ kind: "output", lines: [[{ text: `✗ ${body.error}`, tone: "error" }]] });
        else {
          push({ kind: "output", lines: body.lines });
          if (body.refresh) router.refresh();
        }
      } catch {
        push({ kind: "output", lines: [[{ text: "✗ Network error. Check your connection and try again.", tone: "error" }]] });
      } finally {
        setBusy(false);
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    },
    [push, router, storageKey],
  );

  // Greet with the live room status.
  const greeted = useRef(false);
  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    void execute("status");
  }, [execute]);

  function complete() {
    const parts = value.split(" ");
    if (parts.length === 1) {
      const matches = names.filter((n) => n.startsWith(parts[0].toLowerCase()));
      if (matches.length === 1) setValue(`${matches[0]} `);
      else if (matches.length > 1) push({ kind: "output", lines: [[{ text: matches.join("   "), tone: "muted" }]] });
      return;
    }
    const options = Object.hasOwn(SUBCOMMANDS, parts[0]) ? SUBCOMMANDS[parts[0]] : [];
    const last = parts[parts.length - 1].toLowerCase();
    const matches = options.filter((o) => o.startsWith(last));
    if (matches.length === 1) setValue([...parts.slice(0, -1), `${matches[0]} `].join(" "));
    else if (matches.length > 1) push({ kind: "output", lines: [[{ text: matches.join("   "), tone: "muted" }]] });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const history = historyRef.current;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!busy) void execute(value);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!history.length) return;
      if (cursorRef.current === -1) draftRef.current = value;
      cursorRef.current = Math.min(cursorRef.current + 1, history.length - 1);
      setValue(history[cursorRef.current]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (cursorRef.current <= 0) {
        cursorRef.current = -1;
        setValue(draftRef.current);
      } else {
        cursorRef.current -= 1;
        setValue(history[cursorRef.current]);
      }
    } else if (e.key === "Tab") {
      e.preventDefault();
      complete();
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setEntries([]);
    } else if (e.key === "c" && e.ctrlKey && !window.getSelection()?.toString()) {
      e.preventDefault();
      push({ kind: "input", text: `${value}^C` });
      setValue("");
    }
  }

  const prompt = (
    <span className="shrink-0 select-none">
      <span className="text-free">{login}</span>
      <span className="text-muted">@</span>
      <span className="text-brand">1337-bg</span>
      <span className="text-muted">:~$ </span>
    </span>
  );

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line-strong bg-[#07090c] shadow-[0_30px_80px_-30px_rgba(0,0,0,.8)]",
        className,
      )}
      onMouseUp={() => {
        if (!window.getSelection()?.toString()) inputRef.current?.focus();
      }}
    >
      {/* Window chrome */}
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
        <div className="flex gap-1.5" aria-hidden>
          <span className="size-3 rounded-full bg-[#ff5f57]" />
          <span className="size-3 rounded-full bg-[#febc2e]" />
          <span className="size-3 rounded-full bg-[#28c840]" />
        </div>
        <p className="flex-1 truncate text-center font-mono text-xs text-muted">
          {login}@1337-bg — room-reserve {role !== "STUDENT" && <span className="text-brand">· {role.toLowerCase()}</span>}
        </p>
        <span className="w-12" />
      </div>

      {/* Scrollback */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        className={cn("min-h-0 flex-1 overflow-y-auto px-4 py-3 font-mono leading-relaxed", compact ? "text-[13px]" : "text-[13px] sm:text-sm")}
      >
        {entries.map((entry) =>
          entry.kind === "banner" ? (
            <Banner key={entry.id} compact={compact} />
          ) : entry.kind === "input" ? (
            <div key={entry.id} className="flex whitespace-pre-wrap break-all">
              {prompt}
              <span>{entry.text}</span>
            </div>
          ) : (
            <div key={entry.id} className="mb-2 animate-fade-in">
              {entry.lines.map((line, i) => (
                <div key={i} className="min-h-[1.5em] whitespace-pre-wrap break-words">
                  {line.map((seg, j) => (
                    <span key={j} className={TONE[seg.tone ?? "default"]}>
                      {seg.text}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ),
        )}

        {/* Input line */}
        <div className="flex items-center">
          {prompt}
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            autoFocus={autoFocus}
            disabled={busy}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            aria-label="Terminal command"
            className="min-w-0 flex-1 bg-transparent text-fg caret-brand outline-none focus-visible:outline-none placeholder:text-faint disabled:opacity-60"
            placeholder={entries.length <= 2 ? "type help, or click a suggestion below" : ""}
          />
          {busy && <span className="ml-2 text-muted animate-pulse">running…</span>}
        </div>
      </div>

      {/* Suggestions */}
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-line bg-surface/60 px-3 py-2">
        <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-faint">try</span>
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            onClick={() => {
              if (s.endsWith(" ")) {
                setValue(s);
                inputRef.current?.focus();
              } else void execute(s);
            }}
            className="shrink-0 rounded-lg border border-line bg-surface-2 px-2.5 py-1 font-mono text-xs text-muted transition hover:border-brand/50 hover:text-brand disabled:opacity-50"
          >
            {s.trim()}
          </button>
        ))}
      </div>
    </div>
  );
}

function Banner({ compact }: { compact: boolean }) {
  return (
    <div className="mb-3 select-none">
      {!compact && (
        <pre className="hidden text-[11px] leading-tight text-brand sm:block" aria-hidden>
          {String.raw` ___  ___   ___  __  __    ___  ___  ___  ___  ___ __   __ ___
| _ \/ _ \ / _ \|  \/  |  | _ \| __|/ __|| __|| _ \\ \ / /| __|
|   / (_) | (_) | |\/| |  |   /| _| \__ \| _| |   / \ V / | _|
|_|_\\___/ \___/|_|  |_|  |_|_\|___||___/|___||_|_\  \_/  |___|`}
        </pre>
      )}
      <p className="mt-1 text-muted">
        Book the meeting room from here. Type <span className="text-brand">help</span> to see every command.
      </p>
    </div>
  );
}
