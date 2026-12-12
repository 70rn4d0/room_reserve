# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

**Room Reserve** — a web platform where students book the school's private
meeting room, and the Bocal (staff office) tracks who holds the physical room
key. The full product spec is in [IDEA.md](IDEA.md); it is the source of truth
for features, rules, and the data model. Read it before starting any feature,
and update it when a product decision changes.

This project will be delivered to the school and **published as open source**
on GitHub, so code, commits, and docs must be clean, presentable, and secure.

@AGENTS.md — this Next.js version (16) differs from older versions: read the
bundled docs in `node_modules/next/dist/docs/` before using a Next.js API.

## Current status

Phase 1 (MVP) is built: 42 sign-in limited to 1337 Benguerir, booking (web +
terminal), Bocal key lock/unlock, opening hours and closures, key log, admin
rules, TV board. From Phase 2: automatic no-shows, strikes and suspensions
(`src/lib/strikes.ts`, `src/lib/maintenance.ts`), user management
(`/staff/users`, `src/lib/management.ts`) and an append-only audit trail
(`AuditEvent`). Still to do from Phase 2: notifications, extend / early return.

## Tech stack

- Next.js 16 (App Router, Turbopack, `proxy.ts` instead of middleware) + TypeScript strict
- Tailwind CSS 4 with hand-written components in `src/components/ui` (no shadcn CLI)
- PostgreSQL 17 + Prisma 7 (`prisma-client` generator → `src/generated/prisma`, `@prisma/adapter-pg`)
- Custom 42 Intra OAuth2 + database sessions (`src/lib/auth/*`) — no Auth.js
- Zod for input validation · Vitest (unit + integration against real Postgres) · Playwright
- Docker: Postgres for dev (`docker-compose.yml`); production stack in `docker-compose.prod.yml`, driven by the `Makefile`

## Commands

```
make                           # list every command (Makefile)
make setup                     # first time: .env, npm install, db, migrations, seed
make dev                       # Postgres in Docker + app on http://localhost:3000
make migration NAME=…          # after editing prisma/schema.prisma
make test                      # Vitest — starts the db container if needed
make check                     # lint, typecheck, tests, npm audit, build (= CI)
npm run ft:campuses            # list 42 campus ids (needs FT_CLIENT_ID/SECRET)

make init / make deploy        # production: docker-compose.prod.yml + .env.production
make status · logs · backup · restore FILE=…   # see docs/DEPLOYMENT.md
```

Development uses `docker-compose.yml` (Postgres only); production uses
`docker-compose.prod.yml` (db + migrate/seed + app + optional Caddy, project
`room-reserve-prod`). Keep both, the Makefile and docs/DEPLOYMENT.md in sync. CI
runs a real `make deploy`, backup and restore.

Docker Desktop is installed at `D:\Docker\DockerDesktop` (data in `D:\Docker\data`).
On Windows use `127.0.0.1`, not `localhost`, in `DATABASE_URL` (IPv6 `::1` is not forwarded).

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
   rows (a DB trigger enforces it); corrections are new events.
7. **Booking status follows the state machine** in IDEA.md §5.3. Put all
   transitions in one module (e.g. `src/lib/booking/state.ts`); never set
   `status` directly elsewhere.
8. **Rule changes are not retroactive.** Changing settings affects only new
   bookings.
9. **Time:** store all timestamps in UTC (`timestamptz`); convert to the school's
   time zone (`APP_TIMEZONE`) only on the **server**, and send pre-formatted
   labels to client components — browsers' time-zone data can differ.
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
- Time-based transitions (no-show, overdue, reminders) run in `runMaintenance()`
  (`src/lib/maintenance.ts`), started every minute from `src/instrumentation.ts`.
  It must stay idempotent — running it twice, or on two servers at once, must not
  create duplicate strikes or notifications (guard updates by current status;
  `Strike` is unique per booking + reason).
- Management actions (roles, suspensions, strikes, rules, hours) write an
  `AuditEvent` in the same transaction. Like `KeyEvent`, it is append-only.
- Configurable rules are read from the `Setting` table, with defaults in one
  file. Never hard-code limits like "60 minutes" in components.

## Security rules (open-source project — never weaken these)

- Every state-changing entry point checks the role on the server **and** the
  service re-checks it (`assertRole`). Never trust the UI or the client.
- New API routes that change state must call `isSameOrigin()` and `rateLimit()`
  from `src/lib/security.ts`. Server actions go through `run()` in `src/app/actions.ts`.
- Validate all input with Zod; keep raw SQL in tagged templates (`$queryRaw\`…\``),
  never string-built. `$executeRawUnsafe` is for tests only.
- Look up user-supplied keys with `Object.hasOwn`, never `key in obj` / `obj[key]`
  on plain objects (`__proto__`, `constructor`).
- Never render text taken from the URL; use fixed codes (see `login-errors.ts`).
- No `dangerouslySetInnerHTML`. Keep the nonce CSP in `src/proxy.ts`; add new
  external origins there deliberately.
- The dev sign-in must stay fenced (DEV_AUTH + non-production + localhost).
- Never log or commit secrets, tokens, or `.env`. Run `npm audit` after adding a
  dependency; CI also runs gitleaks, Semgrep and CodeQL.
- See SECURITY.md for the full model and the deployment checklist.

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
- CI (`.github/workflows/ci.yml`) must stay green: lint, typecheck, tests,
  audit, build, gitleaks, Semgrep.
- Commit messages: Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`,
  `refactor:`, `chore:`), short imperative subject line.
- Never commit secrets: `.env*` files (except `.env.example`), OAuth client
  secrets, database dumps. Keep `.env.example` up to date with every new
  variable (empty values).
- Only commit or push when the user asks.

## Working with the user

- The user is building this to present to their school (1337 Benguerir) and may
  open-source it. Explain decisions simply and briefly, and flag anything that needs the school's input (see the
  open questions in IDEA.md §12).
- Build in the phase order of IDEA.md §11 (MVP first). Do not start Phase 2/3
  features unless asked.
