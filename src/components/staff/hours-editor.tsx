"use client";

import { CalendarOff, Plus, Save, Trash2, X } from "lucide-react";
import { useState } from "react";
import { addExceptionAction, deleteExceptionAction, saveWeeklyHoursAction } from "@/app/actions";
import { useAction } from "@/components/use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { formatDateShort, formatMinutes, parseClock, WEEKDAYS } from "@/lib/time";

type Window = { startMin: number; endMin: number };
type Day = { weekday: number; windows: Window[] };
export type ExceptionView = { id: string; date: string; type: "CLOSED" | "OPEN"; startMin: number | null; endMin: number | null; reason: string };

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const input = "h-9 rounded-lg border border-line bg-surface-2 px-2.5 font-mono text-sm outline-none focus:border-brand";

export function WeeklyHoursEditor({ initial }: { initial: Day[] }) {
  const { run, isBusy } = useAction();
  const [days, setDays] = useState<Day[]>(initial);
  const [dirty, setDirty] = useState(false);

  function update(weekday: number, fn: (w: Window[]) => Window[]) {
    setDays((ds) => ds.map((d) => (d.weekday === weekday ? { ...d, windows: fn(d.windows) } : d)));
    setDirty(true);
  }

  return (
    <Card>
      <CardHeader
        title="Weekly opening hours"
        description="When students can book. Keep them inside Bocal hours — the key must be picked up and returned."
        action={
          <Button size="sm" icon={<Save className="size-4" />} disabled={!dirty} loading={isBusy("save")} onClick={() => run("save", () => saveWeeklyHoursAction(days), () => setDirty(false))}>
            Save
          </Button>
        }
      />
      <ul className="divide-y divide-line">
        {ORDER.map((wd) => {
          const day = days.find((d) => d.weekday === wd)!;
          const open = day.windows.length > 0;
          return (
            <li key={wd} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
              <div className="flex w-40 items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={open}
                  aria-label={`${WEEKDAYS[wd]} open`}
                  onClick={() => update(wd, (w) => (w.length ? [] : [{ startMin: 540, endMin: 1080 }]))}
                  className={cn("relative h-6 w-10 rounded-full transition", open ? "bg-brand" : "bg-surface-3")}
                >
                  <span className={cn("absolute top-1 size-4 rounded-full bg-white transition-all", open ? "left-5" : "left-1")} />
                </button>
                <span className={cn("font-medium", !open && "text-muted")}>{WEEKDAYS[wd]}</span>
              </div>
              <div className="flex flex-1 flex-wrap items-center gap-2">
                {!open && <span className="text-sm text-faint">Closed</span>}
                {day.windows.map((w, i) => (
                  <div key={i} className="flex items-center gap-1.5 rounded-xl border border-line bg-surface-2/50 p-1.5">
                    <TimeInput value={w.startMin} onChange={(v) => update(wd, (ws) => ws.map((x, j) => (j === i ? { ...x, startMin: v } : x)))} label="Opens" />
                    <span className="text-faint">–</span>
                    <TimeInput value={w.endMin} onChange={(v) => update(wd, (ws) => ws.map((x, j) => (j === i ? { ...x, endMin: v } : x)))} label="Closes" />
                    <button type="button" onClick={() => update(wd, (ws) => ws.filter((_, j) => j !== i))} className="rounded-md p-1 text-faint hover:text-overdue" aria-label="Remove time range">
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
                {open && day.windows.length < 4 && (
                  <button
                    type="button"
                    onClick={() => update(wd, (ws) => [...ws, { startMin: Math.min(1380, (ws.at(-1)?.endMin ?? 840) + 60), endMin: Math.min(1440, (ws.at(-1)?.endMin ?? 840) + 180) }])}
                    className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-fg"
                  >
                    <Plus className="size-4" /> Add range
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function TimeInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <input
      type="time"
      step={300}
      aria-label={label}
      value={formatMinutes(Math.min(value, 1439))}
      onChange={(e) => {
        const v = parseClock(e.target.value);
        if (v !== null) onChange(v);
      }}
      className={cn(input, "w-[6.5rem] [color-scheme:dark]")}
    />
  );
}

export function ExceptionsEditor({ exceptions, today }: { exceptions: ExceptionView[]; today: string }) {
  const { run, isBusy } = useAction();
  const [type, setType] = useState<"CLOSED" | "OPEN">("CLOSED");
  const [allDay, setAllDay] = useState(true);
  const [form, setForm] = useState({ date: today, start: "09:00", end: "12:00", reason: "" });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const whole = type === "CLOSED" && allDay;
    run("add", () =>
      addExceptionAction({
        date: form.date,
        type,
        startMin: whole ? null : parseClock(form.start),
        endMin: whole ? null : parseClock(form.end),
        reason: form.reason,
      }),
      () => setForm((f) => ({ ...f, reason: "" })),
    );
  }

  return (
    <Card>
      <CardHeader title="Closures & extra openings" icon={<CalendarOff className="size-4" />} description="Holidays, exams, maintenance — or a special opening. Closing a time cancels the bookings in it." />
      <form onSubmit={submit} className="grid gap-3 border-b border-line p-5 sm:grid-cols-2">
        <div className="flex gap-1 rounded-xl border border-line bg-surface-2 p-1 sm:col-span-2">
          {(["CLOSED", "OPEN"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={cn("flex-1 rounded-lg py-1.5 text-sm transition", type === t ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}
            >
              {t === "CLOSED" ? "Close the room" : "Extra opening"}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Date</span>
          <input type="date" required min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={cn(input, "[color-scheme:dark]")} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Reason (students see it)</span>
          <input required minLength={2} maxLength={120} placeholder={type === "CLOSED" ? "e.g. Exam day" : "e.g. Hackathon"} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={cn(input, "font-sans")} />
        </label>
        {type === "CLOSED" && (
          <label className="flex items-center gap-2 text-sm text-muted sm:col-span-2">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="accent-[var(--color-brand)]" />
            Whole day
          </label>
        )}
        {(type === "OPEN" || !allDay) && (
          <>
            <label className="grid gap-1 text-sm">
              <span className="text-muted">From</span>
              <input type="time" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className={cn(input, "[color-scheme:dark]")} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-muted">To</span>
              <input type="time" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className={cn(input, "[color-scheme:dark]")} />
            </label>
          </>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" size="sm" icon={<Plus className="size-4" />} loading={isBusy("add")} variant={type === "CLOSED" ? "danger" : "primary"}>
            {type === "CLOSED" ? "Add closure" : "Add opening"}
          </Button>
        </div>
      </form>
      {exceptions.length ? (
        <ul className="divide-y divide-line">
          {exceptions.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <div className="flex items-center gap-3">
                <Badge tone={e.type === "CLOSED" ? "overdue" : "free"}>{e.type === "CLOSED" ? "Closed" : "Open"}</Badge>
                <div>
                  <p className="font-medium">
                    {formatDateShort(e.date)}
                    <span className="ml-2 font-mono text-muted">{e.startMin === null ? "all day" : `${formatMinutes(e.startMin)}–${formatMinutes(e.endMin!)}`}</span>
                  </p>
                  <p className="text-muted">{e.reason}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => run(`del-${e.id}`, () => deleteExceptionAction(e.id))}
                disabled={isBusy(`del-${e.id}`)}
                className="rounded-lg p-2 text-faint hover:bg-surface-2 hover:text-overdue"
                aria-label="Remove"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-center text-sm text-muted">No upcoming closures.</p>
      )}
    </Card>
  );
}
