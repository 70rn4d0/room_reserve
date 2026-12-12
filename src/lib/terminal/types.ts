// Shared between the server command runner and the browser terminal.

export type Tone = "default" | "muted" | "success" | "error" | "warn" | "accent" | "heading";

/** A line is a list of colored segments. */
export type Segment = { text: string; tone?: Tone };
export type Line = Segment[];

export type TerminalResponse = {
  lines: Line[];
  /** The command changed data: the rest of the page should refresh. */
  refresh?: boolean;
};

export type CommandInfo = { name: string; usage: string; summary: string; group: "student" | "staff" | "admin" };

export const COMMANDS: CommandInfo[] = [
  { name: "help", usage: "help [command]", summary: "List commands, or explain one", group: "student" },
  { name: "status", usage: "status", summary: "Is the room free? Who has the key?", group: "student" },
  { name: "slots", usage: "slots [date] [duration]", summary: "Show free times (default: today, 30m)", group: "student" },
  { name: "book", usage: "book [date] <time> <duration>", summary: "Reserve the room, e.g. book 14:00 45m", group: "student" },
  { name: "bookings", usage: "bookings", summary: "Your upcoming bookings", group: "student" },
  { name: "cancel", usage: "cancel <id>", summary: "Cancel a booking, e.g. cancel 12", group: "student" },
  { name: "hours", usage: "hours", summary: "Opening hours for the next 7 days", group: "student" },
  { name: "rules", usage: "rules", summary: "Booking limits", group: "student" },
  { name: "whoami", usage: "whoami", summary: "Your account, strikes and suspension", group: "student" },
  { name: "strikes", usage: "strikes", summary: "Your strikes and why", group: "student" },
  { name: "clear", usage: "clear", summary: "Clear the screen (or Ctrl+L)", group: "student" },
  { name: "today", usage: "today [date]", summary: "All bookings of a day", group: "staff" },
  { name: "key", usage: "key", summary: "Key status", group: "staff" },
  { name: "key lock", usage: "key lock <login|id>", summary: "Give the key to a student (locks it)", group: "staff" },
  { name: "key unlock", usage: "key unlock", summary: "Key returned to the Bocal (unlocks it)", group: "staff" },
  { name: "key log", usage: "key log [n]", summary: "Last key movements", group: "staff" },
  { name: "noshow", usage: "noshow <id>", summary: "Mark a booking as no-show (+1 strike)", group: "staff" },
  { name: "user", usage: "user <login>", summary: "A student's record: strikes, bookings", group: "staff" },
  { name: "strike", usage: "strike <login> <reason>", summary: "Add a strike by hand", group: "staff" },
  { name: "unstrike", usage: "unstrike <id> <reason>", summary: "Remove a strike (kept in history)", group: "staff" },
  { name: "suspend", usage: "suspend <login> <days> <reason>", summary: "Stop someone from booking", group: "staff" },
  { name: "unsuspend", usage: "unsuspend <login>", summary: "Let them book again", group: "staff" },
  { name: "role", usage: "role <login> <student|staff|admin>", summary: "Change someone's role", group: "admin" },
];

export const t = {
  plain: (text: string): Segment => ({ text }),
  muted: (text: string): Segment => ({ text, tone: "muted" }),
  ok: (text: string): Segment => ({ text, tone: "success" }),
  err: (text: string): Segment => ({ text, tone: "error" }),
  warn: (text: string): Segment => ({ text, tone: "warn" }),
  accent: (text: string): Segment => ({ text, tone: "accent" }),
  head: (text: string): Segment => ({ text, tone: "heading" }),
};
