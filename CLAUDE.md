# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

**Room Reserve** — a web platform where students book the school's private
meeting room, and the Bocal (staff office) tracks who holds the physical room
key. The full product spec is in [IDEA.md](IDEA.md); it is the source of truth
for features, rules, and the data model. Read it before starting any feature,
and update it when a product decision changes.

This project will be delivered to the school and published on GitHub, so code,
commits, and docs must be clean and presentable.

## Current status

Planning phase — no code yet. The stack below is the agreed recommendation;
confirm with the user before deviating from it. When the project is scaffolded,
replace the "Commands" section with the real commands.

## Tech stack

- Next.js (App Router) + TypeScript (strict mode)
- Tailwind CSS + shadcn/ui
- PostgreSQL + Prisma
- Auth.js (NextAuth) — 42 Intra OAuth provider if the school is in the 42 network
- Zod for input validation
- Vitest (unit/integration) + Playwright (end-to-end)
- Docker Compose for local dev (app + Postgres)

## Commands

_To be filled in after scaffolding._ Expected:

```
docker compose up -d db      # start Postgres
npm run dev                  # start the app
npm run lint                 # ESLint
npm run typecheck            # tsc --noEmit
npm test                     # Vitest
npm run test:e2e             # Playwright
npx prisma migrate dev       # apply migrations
```

## Domain rules (never break these)

These are the core invariants of the system. Any change that touches booking or
key logic must keep them true, and must have tests that prove it.

1. **No double booking.** Two non-cancelled bookings for the same room can never
   overlap (including the buffer). Enforce this in the **database** with a
   PostgreSQL exclusion constraint on a `tstzrange` (add it via a raw SQL
   migration, since Prisma cannot express it), not only in application code.
2. **Bookings only inside availability.** A booking must fit fully inside a
   staff-defined availability window and must end before the Bocal closes.
3. **Limits are enforced on the server**: max duration, daily minutes, max
   future bookings, booking horizon, suspensions. The UI may also check them,
   but the server is the authority.
4. **One key holder at a time.** A key with status `WITH_STUDENT` cannot be given
   to anyone else until it is returned.
5. **Only staff change key status.** Students can never mark a key as given or
   returned.
6. **The key audit log (`KeyEvent`) is append-only.** Never update or delete
   rows; corrections are new `CORRECTED` events.
7. **Booking status follows the state machine** in IDEA.md §5.3. Put all
   transitions in one module (e.g. `src/lib/booking/state.ts`); never set
   `status` directly elsewhere.
8. **Rule changes are not retroactive.** Changing settings affects only new
   bookings.
9. **Time:** store all timestamps in UTC (`timestamptz`); convert to the school's
   time zone only for display. Never use the server's local time.
10. **Privacy:** public views show only the user's `login`. Never expose email,
    full name, or strikes on public pages.

## Architecture conventions

- Business logic lives in `src/lib/` (pure, testable functions), not in React
  components or route handlers. Route handlers / server actions: validate input
  with Zod → check auth and role → call a `src/lib` function → return.
- Every server action and API route checks the role on the server. Use one
  shared helper (e.g. `requireRole('STAFF')`).
- Multi-step writes (booking + key event, cancel + notification) run in a single
  database transaction.
- Time-based transitions (no-show, overdue, reminders) run in a scheduled job
  that is idempotent — running it twice must not create duplicate strikes or
  notifications.
- Configurable rules are read from the `Setting` table, with defaults in one
  file. Never hard-code limits like "60 minutes" in components.

## Code style

- TypeScript strict; no `any` unless justified in a comment.
- Small, named functions; descriptive names in English.
- Comments explain *why*, not *what*.
- UI text in one place so it can be translated later.
- Do not add dependencies without a clear reason; mention new ones to the user.

## Testing

- Unit-test every booking rule and state transition in `src/lib/`, including
  the edge cases listed in IDEA.md §6.
- Include a concurrency test: two simultaneous bookings for the same slot →
  exactly one succeeds.
- Run lint, typecheck, and tests before saying a task is done. Report failures
  honestly.

## Git and GitHub

- Default branch: `main`. Work on feature branches (`feat/booking-calendar`,
  `fix/overdue-job`) and open pull requests.
- Commit messages: Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`,
  `refactor:`, `chore:`), short imperative subject line.
- Never commit secrets: `.env*` files (except `.env.example`), OAuth client
  secrets, database dumps. Keep `.env.example` up to date with every new
  variable (empty values).
- Only commit or push when the user asks.

## Working with the user

- The user is building this to present to their school. Explain decisions
  simply and briefly, and flag anything that needs the school's input (see the
  open questions in IDEA.md §12).
- Build in the phase order of IDEA.md §11 (MVP first). Do not start Phase 2/3
  features unless asked.
