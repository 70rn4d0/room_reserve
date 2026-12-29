import "server-only";
import { earliestStart, freeIntervals, startTimes, type Interval } from "@/lib/availability";
import { hasRole } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/session";
import { cancelBooking, createBooking, listBookingsOfDay, listUpcomingForUser, markNoShow } from "@/lib/booking/service";
import { env } from "@/lib/env";
import { DomainError, errorMessage } from "@/lib/errors";
import { findLockableBooking, getKeyLog, lockKey, unlockKey } from "@/lib/key/service";
import { busyOf, getDayBookings, getMainRoom, getOpening } from "@/lib/rooms";
import { addManualStrike, getUserDetail, liftSuspension, removeStrike, setRole, suspendUser } from "@/lib/management";
import { getSettings } from "@/lib/settings";
import { fairnessRules, listStrikes, STRIKE_LABEL } from "@/lib/strikes";
import { SETTING_LIMITS } from "@/lib/settings-defaults";
import { getRoomStatus } from "@/lib/status";
import { parseBookArgs, parseBookingId, parseDateToken, parseDuration, tokenize } from "@/lib/terminal/parse";
import { COMMANDS, t, type Line, type TerminalResponse } from "@/lib/terminal/types";
import { addDays, daysBetween, formatDateRelative, formatDuration, formatMinutes, formatTime, toLocal } from "@/lib/time";

type Ctx = { user: SessionUser; now: Date; today: string };
type Handler = (args: string[], ctx: Ctx) => Promise<TerminalResponse>;

const out = (...lines: Line[]): TerminalResponse => ({ lines });
const changed = (...lines: Line[]): TerminalResponse => ({ lines, refresh: true });
const fail = (message: string, hint?: string): TerminalResponse =>
  out([t.err("✗ "), t.plain(message)], ...(hint ? [[t.muted(`  ${hint}`)]] : []));

function ranges(intervals: Interval[]): string {
  return intervals.length ? intervals.map((i) => `${formatMinutes(i.start)}–${formatMinutes(i.end)}`).join(", ") : "closed";
}

function requireStaff(ctx: Ctx) {
  if (!hasRole(ctx.user, "STAFF")) throw new DomainError("This command is for Bocal staff only. Type help to see your commands.");
}

// ---------------------------------------------------------------------------

const help: Handler = async ([name], ctx) => {
  const visible = COMMANDS.filter((c) => c.group === "student" || (c.group === "staff" && hasRole(ctx.user, "STAFF")) || (c.group === "admin" && hasRole(ctx.user, "ADMIN")));
  if (name) {
    const matches = visible.filter((c) => c.name === name || c.name.startsWith(`${name} `));
    if (!matches.length) return fail(`No command "${name}".`, "Type help to list commands.");
    return out(...matches.map((c) => [t.accent(c.usage.padEnd(36)), t.muted(c.summary)]), [], ...examples(name));
  }
  const lines: Line[] = [];
  const groups: [string, CommandGroup][] = [
    ["Student", "student"],
    ["Bocal staff", "staff"],
    ["Admin", "admin"],
  ];
  for (const [title, group] of groups) {
    const cmds = visible.filter((c) => c.group === group);
    if (!cmds.length) continue;
    lines.push([t.head(title)]);
    for (const c of cmds) lines.push([t.plain("  "), t.accent(c.usage.padEnd(36)), t.muted(c.summary)]);
    lines.push([]);
  }
  lines.push([t.muted("Dates: today, tomorrow, mon…sun, 24/12, 2026-12-24   Durations: 15m, 30m, 1h")]);
  lines.push([t.muted("Tips: ↑/↓ history · Tab completes · Ctrl+L clears")]);
  return out(...lines);
};
type CommandGroup = (typeof COMMANDS)[number]["group"];

function examples(name: string): Line[] {
  const ex: Record<string, string[]> = {
    book: ["book 14:00 45m", "book tomorrow 9:30 1h", "book fri 14:00-14:45", "book 24/12 10:00 30m"],
    slots: ["slots", "slots tomorrow", "slots fri 1h"],
    cancel: ["cancel 12"],
    key: ["key lock jdoe", "key lock 12", "key unlock", "key log 20"],
    today: ["today", "today tomorrow"],
    role: ["role jdoe staff"],
    suspend: ["suspend jdoe 3 left the key in the room"],
    strike: ["strike jdoe left the room messy"],
    unstrike: ["unstrike 4 valid excuse (doctor)"],
    user: ["user jdoe"],
  };
  return (ex[name] ?? []).map((e) => [t.muted("  $ "), t.plain(e)]);
}

const status: Handler = async (_args, ctx) => {
  const s = await getRoomStatus(ctx.now);
  const tz = env.timeZone;
  const at = (iso: string | null) => (iso ? formatTime(new Date(iso), tz) : "?");
  const lines: Line[] = [[t.head(s.roomName), ...(s.roomLocation ? [t.muted(` · ${s.roomLocation}`)] : [])]];
  switch (s.state) {
    case "FREE":
      lines.push([t.ok("● Free"), t.plain(" — the key is at the Bocal.")]);
      break;
    case "CLOSED":
      lines.push([t.muted("● Closed"), t.plain(" — outside opening hours. The key is at the Bocal.")]);
      break;
    case "RESERVED":
      lines.push([t.warn("● Reserved"), t.plain(` by `), t.accent(`@${s.person?.login}`), t.plain(` ${at(s.since)}–${at(s.until)} — key not picked up yet.`)]);
      break;
    case "IN_USE":
      lines.push([t.accent("● In use"), t.plain(" — 🔑 key is with "), t.accent(`@${s.person?.login}`), t.plain(` since ${at(s.since)}, due back ${at(s.until)}.`)]);
      break;
    case "OVERDUE":
      lines.push([t.err("● Overdue"), t.plain(" — 🔑 key is with "), t.accent(`@${s.person?.login}`), t.err(` ${formatDuration(s.overdueMinutes)} late`), t.plain(` (due ${at(s.until)}).`)]);
      break;
    case "KEY_LOST":
      lines.push([t.err("● Key lost"), t.plain(" — bookings are paused. Ask the Bocal.")]);
      break;
  }
  if (s.next) {
    const d = toLocal(new Date(s.next.startAt), tz).date;
    lines.push([t.muted("Next: "), t.plain(`${formatDateRelative(d, ctx.today)} ${at(s.next.startAt)}–${at(s.next.endAt)} `), t.accent(`@${s.next.person.login}`)]);
  }
  return out(...lines);
};

const slots: Handler = async (args, ctx) => {
  const settings = await getSettings();
  let date = ctx.today;
  let duration = Math.min(30, settings.maxDurationMinutes);
  for (const a of args) {
    const d = parseDateToken(a, ctx.today);
    const dur = parseDuration(a);
    if (d) date = d;
    else if (dur) duration = dur;
    else return fail(`"${a}" is not a date or duration.`, "Example: slots tomorrow 45m");
  }
  if (daysBetween(ctx.today, date) < 0) return fail("That date is in the past.");
  const room = await getMainRoom();
  const opening = (await getOpening(room.id, [date])).get(date)!;
  const header: Line = [t.head(`${formatDateRelative(date, ctx.today)}`), t.muted(` · open ${ranges(opening.windows)}`)];
  if (opening.closedReason) return out(header, [t.warn("Closed: "), t.plain(opening.closedReason)]);
  const bookings = await getDayBookings(room.id, date, env.timeZone);
  const notBefore = date === ctx.today ? earliestStart(toLocal(ctx.now, env.timeZone).minutes, settings.slotMinutes, duration, settings.pickupGraceMinutes) : null;
  const free = freeIntervals(opening.windows, busyOf(bookings), settings.bufferMinutes, notBefore);
  const starts = startTimes(free, duration, settings.slotMinutes);
  const lines: Line[] = [header];
  if (bookings.length) lines.push([t.muted("Booked: "), t.plain(bookings.map((b) => `${formatMinutes(b.start)}–${formatMinutes(b.end)} @${b.login}`).join(", "))]);
  if (!starts.length) {
    lines.push([t.warn(`No free ${formatDuration(duration)} slot.`), t.muted(" Try another day or a shorter duration.")]);
    return out(...lines);
  }
  lines.push([t.ok(`Free for ${formatDuration(duration)}: `), t.plain(ranges(free))]);
  lines.push([t.muted("Start times: "), t.plain(starts.slice(0, 24).map(formatMinutes).join(" ") + (starts.length > 24 ? " …" : ""))]);
  const dateArg = date === ctx.today ? "" : `${date} `;
  lines.push([t.muted("Book with: "), t.accent(`book ${dateArg}${formatMinutes(starts[0])} ${duration}m`)]);
  return out(...lines);
};

const book: Handler = async (args, ctx) => {
  const parsed = parseBookArgs(args, ctx.today);
  if (typeof parsed === "string") return fail(parsed, "Examples: book 14:00 45m · book tomorrow 9:30 1h · book fri 14:00-14:45");
  const b = await createBooking(ctx.user, parsed, ctx.now);
  const end = parsed.startMin + parsed.durationMin;
  return changed(
    [t.ok("✓ Booked "), t.accent(`#${b.id}`), t.plain(` — ${formatDateRelative(parsed.date, ctx.today)} ${formatMinutes(parsed.startMin)}–${formatMinutes(end)} (${formatDuration(parsed.durationMin)})`)],
    [t.muted("  Go to the Bocal at the start time to get the key. Cancel with "), t.accent(`cancel ${b.id}`)],
  );
};

const bookings: Handler = async (_args, ctx) => {
  const list = await listUpcomingForUser(ctx.user.id, ctx.now);
  if (!list.length) return out([t.muted("No upcoming bookings. "), t.plain("Try "), t.accent("slots"), t.plain(" then "), t.accent("book 14:00 30m")]);
  const tz = env.timeZone;
  return out(
    [t.head("ID     When                   Status")],
    ...list.map((b) => {
      const d = toLocal(b.startAt, tz).date;
      const when = `${formatDateRelative(d, ctx.today)} ${formatTime(b.startAt, tz)}–${formatTime(b.endAt, tz)}`;
      return [t.accent(`#${b.id}`.padEnd(7)), t.plain(when.padEnd(23)), b.status === "ACTIVE" ? t.accent("🔑 key with you") : t.ok("reserved")];
    }),
  );
};

const cancel: Handler = async ([idArg, ...reason], ctx) => {
  const id = parseBookingId(idArg);
  if (id === null) return fail("Which booking? Example: cancel 12", "See your booking ids with: bookings");
  await cancelBooking(ctx.user, id, reason.join(" ") || undefined, ctx.now);
  return changed([t.ok("✓ Cancelled "), t.accent(`#${id}`), t.plain(". The time is free for others again.")]);
};

const hours: Handler = async (_args, ctx) => {
  const room = await getMainRoom();
  const dates = Array.from({ length: 7 }, (_, i) => addDays(ctx.today, i));
  const opening = await getOpening(room.id, dates);
  return out(
    [t.head("Opening hours")],
    ...dates.map((d) => {
      const o = opening.get(d)!;
      return [t.plain(formatDateRelative(d, ctx.today).padEnd(12)), o.closedReason ? t.warn(`closed — ${o.closedReason}`) : t.plain(ranges(o.windows))];
    }),
  );
};

const rules: Handler = async () => {
  const s = await getSettings();
  return out(
    [t.head("Booking rules")],
    ...(Object.keys(SETTING_LIMITS) as (keyof typeof s)[]).map((k) => [t.plain(`  ${SETTING_LIMITS[k].label}: `.padEnd(44)), t.accent(String(s[k]))]),
    [],
    ...fairnessRules(s).map((rule) => [t.warn(`  ⚠ ${rule}`)]),
  );
};

const whoami: Handler = async (_args, ctx) => {
  const { user, activeStrikes } = await getUserDetail(ctx.user.login, ctx.now);
  const settings = await getSettings();
  const lines: Line[] = [[t.accent(`@${user.login}`), t.muted(` · ${user.displayName} · `), t.plain(user.role.toLowerCase())]];
  lines.push(strikeSummary(activeStrikes, settings.strikesToSuspend));
  if (user.suspendedUntil && user.suspendedUntil > ctx.now) lines.push([t.err("⛔ Booking suspended until "), t.plain(dateTime(user.suspendedUntil, ctx))]);
  return out(...lines);
};

function dateTime(d: Date, ctx: Ctx): string {
  return `${formatDateRelative(toLocal(d, env.timeZone).date, ctx.today)} ${formatTime(d, env.timeZone)}`;
}

function strikeSummary(active: number, limit: number): Line {
  const tone = active === 0 ? t.ok : active + 1 >= limit && limit > 0 ? t.err : t.warn;
  return [tone(`${active} active strike${active === 1 ? "" : "s"}`), t.muted(limit > 0 ? ` (suspension at ${limit})` : "")];
}

const strikes: Handler = async (_args, ctx) => {
  const [list, settings] = await Promise.all([listStrikes(ctx.user.id, 20), getSettings()]);
  const active = list.filter((s) => !s.removedAt && s.expiresAt > ctx.now);
  if (!list.length) return out([t.ok("✓ No strikes. Thanks for returning the key on time!")]);
  return out(
    strikeSummary(active.length, settings.strikesToSuspend),
    ...list.map((s) => strikeLine(s, ctx)),
    ...fairnessRules(settings).map((rule) => [t.muted(`  ${rule}`)]),
    [t.muted("  Talk to the Bocal if a strike is wrong.")],
  );
};

function strikeLine(s: Awaited<ReturnType<typeof listStrikes>>[number], ctx: Ctx): Line {
  const state = s.removedAt ? t.muted(`removed by @${s.removedBy?.login ?? "?"}`) : s.expiresAt <= ctx.now ? t.muted("expired") : t.warn(`counts until ${formatDateRelative(toLocal(s.expiresAt, env.timeZone).date, ctx.today).toLowerCase()}`);
  return [
    t.muted(`  #${s.id}`.padEnd(7)),
    t.plain(`${formatDateRelative(toLocal(s.createdAt, env.timeZone).date, ctx.today)}`.padEnd(12)),
    t.plain(STRIKE_LABEL[s.reason].padEnd(17)),
    t.muted(s.note ? `${s.note.slice(0, 40)}  ` : ""),
    state,
  ];
}

const today: Handler = async ([dateArg], ctx) => {
  requireStaff(ctx);
  const date = dateArg ? parseDateToken(dateArg, ctx.today) : ctx.today;
  if (!date) return fail(`"${dateArg}" is not a date.`);
  const list = await listBookingsOfDay(date);
  if (!list.length) return out([t.muted(`No bookings ${formatDateRelative(date, ctx.today).toLowerCase()}.`)]);
  const tz = env.timeZone;
  const label = {
    CONFIRMED: t.warn("reserved"),
    ACTIVE: t.accent("🔑 key out"),
    COMPLETED: t.ok("done"),
    CANCELLED: t.muted("cancelled"),
    NO_SHOW: t.warn("no-show"),
  } as const;
  return out(
    [t.head(`${formatDateRelative(date, ctx.today)} — ${list.length} booking${list.length > 1 ? "s" : ""}`)],
    ...list.map((b) => [
      t.accent(`#${b.id}`.padEnd(7)),
      t.plain(`${formatTime(b.startAt, tz)}–${formatTime(b.endAt, tz)}  `),
      t.plain(`@${b.user.login}`.padEnd(14)),
      label[b.status],
    ]),
  );
};

const key: Handler = async ([sub, arg], ctx) => {
  requireStaff(ctx);
  if (!sub) return status([], ctx);
  if (sub === "lock" || sub === "give") {
    if (!arg) return fail("Who gets the key? Example: key lock jdoe  (or a booking id: key lock 12)");
    const id = parseBookingId(arg);
    const bookingId = id ?? (await findLockableBooking(arg, ctx.now)).id;
    const r = await lockKey(ctx.user, bookingId, ctx.now);
    return changed(
      [t.ok("🔒 Key locked"), t.plain(" — handed to "), t.accent(`@${r.login}`), t.plain(` for booking #${r.bookingId}.`)],
      [t.muted(`  Due back at ${formatTime(r.dueAt, env.timeZone)}. When it comes back: `), t.accent("key unlock")],
    );
  }
  if (sub === "unlock" || sub === "return") {
    const r = await unlockKey(ctx.user, ctx.now);
    return changed(
      [
        t.ok("🔓 Key unlocked"),
        t.plain(" — back at the Bocal from "),
        t.accent(`@${r.login}`),
        r.lateMinutes > 0 ? t.warn(` (${formatDuration(r.lateMinutes)} late${r.strike ? ", +1 strike" : ""})`) : t.plain(""),
        t.plain(". The room is free for others."),
      ],
      ...(r.suspendedUntil ? [[t.err(`  ⛔ @${r.login} is suspended: no booking until `), t.plain(dateTime(r.suspendedUntil, ctx))]] : []),
    );
  }
  if (sub === "log") {
    const n = Math.min(Math.max(Number(arg) || 10, 1), 100);
    const log = await getKeyLog(n);
    if (!log.length) return out([t.muted("No key movements yet.")]);
    const tz = env.timeZone;
    return out(
      ...log.map((e) => {
        const d = toLocal(e.at, tz).date;
        return [
          t.muted(`${formatDateRelative(d, ctx.today)} ${formatTime(e.at, tz)}  `.padStart(18)),
          e.action === "LOCKED" ? t.accent("🔒 locked  ") : e.action === "UNLOCKED" ? t.ok("🔓 unlocked") : t.warn(e.action.toLowerCase().padEnd(10)),
          t.plain(` @${e.student?.login ?? "-"}`.padEnd(14)),
          t.muted(` by @${e.staff.login}${e.note ? ` · ${e.note}` : ""}`),
        ];
      }),
    );
  }
  return fail(`Unknown key command "${sub}".`, "Use: key · key lock <login|id> · key unlock · key log");
};

const noshow: Handler = async ([idArg], ctx) => {
  requireStaff(ctx);
  const id = parseBookingId(idArg);
  if (id === null) return fail("Which booking? Example: noshow 12");
  const r = await markNoShow(ctx.user, id, ctx.now);
  return changed(
    [t.warn("Marked "), t.accent(`#${id}`), t.plain(" as no-show (+1 strike). The rest of the slot is free.")],
    ...(r.suspendedUntil ? [[t.err("  ⛔ Suspended: no booking until "), t.plain(dateTime(r.suspendedUntil, ctx))]] : []),
  );
};

const ROLES = { student: "STUDENT", staff: "STAFF", admin: "ADMIN" } as const;

const role: Handler = async ([login, roleArg], ctx) => {
  if (!hasRole(ctx.user, "ADMIN")) throw new DomainError("Only admins can change roles.");
  const name = roleArg?.toLowerCase() ?? "";
  if (!login || !Object.hasOwn(ROLES, name)) return fail("Usage: role <login> <student|staff|admin>");
  const updated = await setRole(ctx.user, login, ROLES[name as keyof typeof ROLES], ctx.now);
  return changed([t.ok("✓ "), t.accent(`@${updated.login}`), t.plain(` is now ${updated.role.toLowerCase()}.`)]);
};

const user: Handler = async ([login], ctx) => {
  requireStaff(ctx);
  if (!login) return fail("Whose record? Example: user jdoe");
  const [{ user: u, strikes: list, counts, activeStrikes }, settings] = await Promise.all([getUserDetail(login, ctx.now), getSettings()]);
  const lines: Line[] = [
    [t.head(`@${u.login}`), t.muted(` · ${u.displayName} · ${u.role.toLowerCase()} · last seen ${dateTime(u.lastLoginAt, ctx)}`)],
    [
      t.plain("  Bookings: "),
      t.ok(`${counts.COMPLETED ?? 0} completed`),
      t.plain(" · "),
      t.warn(`${counts.NO_SHOW ?? 0} no-show`),
      t.plain(" · "),
      t.muted(`${counts.CANCELLED ?? 0} cancelled`),
      t.plain(" · "),
      t.accent(`${(counts.CONFIRMED ?? 0) + (counts.ACTIVE ?? 0)} upcoming`),
    ],
    [t.plain("  "), ...strikeSummary(activeStrikes, settings.strikesToSuspend)],
  ];
  if (u.suspendedUntil && u.suspendedUntil > ctx.now) lines.push([t.err("  ⛔ Suspended until "), t.plain(dateTime(u.suspendedUntil, ctx)), t.muted(`  →  unsuspend ${u.login}`)]);
  lines.push(...list.slice(0, 10).map((s) => strikeLine(s, ctx)));
  return out(...lines);
};

const strike: Handler = async ([login, ...words], ctx) => {
  requireStaff(ctx);
  if (!login || !words.length) return fail("Usage: strike <login> <reason>", "Example: strike jdoe left the room messy");
  const r = await addManualStrike(ctx.user, login, words.join(" "), ctx.now);
  return changed(
    [t.warn("+1 strike"), t.plain(" for "), t.accent(`@${r.login}`), t.plain(".")],
    ...(r.suspendedLabel ? [[t.err(`  ⛔ They reached the limit: suspended until ${r.suspendedLabel}.`)]] : []),
  );
};

const unstrike: Handler = async ([idArg, ...words], ctx) => {
  requireStaff(ctx);
  const id = parseBookingId(idArg);
  if (id === null || !words.length) return fail("Usage: unstrike <id> <reason>", "Strike ids are shown by: user <login>");
  const r = await removeStrike(ctx.user, id, words.join(" "), ctx.now);
  return changed([t.ok("✓ "), t.plain(`Strike #${id} removed from `), t.accent(`@${r.login}`), t.muted(" (kept in the history).")]);
};

const suspend: Handler = async ([login, daysArg, ...words], ctx) => {
  requireStaff(ctx);
  const days = Number(daysArg);
  if (!login || !Number.isInteger(days) || !words.length) return fail("Usage: suspend <login> <days> <reason>", "Example: suspend jdoe 3 left the key in the room");
  const r = await suspendUser(ctx.user, login, days, words.join(" "), ctx.now);
  return changed([t.err("⛔ "), t.accent(`@${r.login}`), t.plain(` cannot book until ${r.untilLabel}. Their reserved bookings in that time were released.`)]);
};

const unsuspend: Handler = async ([login], ctx) => {
  requireStaff(ctx);
  if (!login) return fail("Usage: unsuspend <login>");
  const r = await liftSuspension(ctx.user, login, ctx.now);
  return changed([t.ok("✓ "), t.accent(`@${r.login}`), t.plain(" can book again.")]);
};

const HANDLERS: Record<string, Handler> = {
  help,
  "?": help,
  status,
  st: status,
  slots,
  free: slots,
  book,
  reserve: book,
  bookings,
  my: bookings,
  ls: bookings,
  cancel,
  hours,
  rules,
  whoami,
  strikes,
  today,
  key,
  noshow,
  role,
  user,
  strike,
  unstrike,
  suspend,
  unsuspend,
};

export async function runCommand(user: SessionUser, line: string, now = new Date()): Promise<TerminalResponse> {
  const [name, ...args] = tokenize(line.trim());
  if (!name) return out();
  const key = name.toLowerCase();
  // Own keys only, so "constructor" or "__proto__" are not mistaken for commands.
  const handler = Object.hasOwn(HANDLERS, key) ? HANDLERS[key] : undefined;
  if (!handler) return fail(`Command not found: ${name}`, "Type help to see what you can do.");
  const ctx: Ctx = { user, now, today: toLocal(now, env.timeZone).date };
  try {
    return await handler(args, ctx);
  } catch (error) {
    return fail(errorMessage(error));
  }
}
