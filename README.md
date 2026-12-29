# Room Reserve

Book the **1337 Benguerir** meeting room for online meetings, and always know
**who has the key**.

- **Students** sign in with their 42 intra account, pick a free slot inside the
  opening hours, and get the key from the Bocal at their start time.
- **The Bocal** *locks* the key to the student's login when they hand it over,
  and *unlocks* it when it comes back — everyone sees the key holder live.
- **Everything works from a terminal too**: `book tomorrow 14:00 45m`,
  `status`, `key lock jdoe`, `key unlock`…

![Home](docs/screenshots/home.png)

| Book a slot | Bocal desk |
|---|---|
| ![Book](docs/screenshots/book.png) | ![Bocal desk](docs/screenshots/bocal-desk.png) |
| **Terminal** | **Sign in** |
| ![Terminal](docs/screenshots/terminal.png) | ![Sign in](docs/screenshots/login.png) |

## Features

- **42 Intra sign-in only** — and only for users whose *primary* campus is 1337 Benguerir.
- **Booking** by day, duration and start time, with fair limits (max length,
  daily minutes, upcoming bookings, how far ahead) set by admins.
- **No double booking, ever** — guaranteed by the database, even when two
  students click the same slot at the same moment.
- **Key tracking**: lock / unlock with an append-only audit log, live
  "in use / overdue" status, and early-pickup window.
- **Opening hours** per weekday, plus closures (which cancel affected bookings)
  and extra openings.
- **Terminal** on its own page or one shortcut away (`Ctrl + \``) on every
  page — history, Tab completion, suggestions.
- **Fair use, automatically**: if the key isn't picked up in time, the booking
  becomes a no-show and the slot is freed for others. A no-show or a late key
  return gives a strike and blocks booking for 30 days (by default); a
  suspended student cannot book, and their reserved bookings are released.
  Too many strikes also suspend. Admins set every number on the Rules page
  (0 days = strike only).
- **User management** for the Bocal: search students, see their record, add or
  remove strikes, suspend or restore access, change roles (admins) — with a
  tamper-proof activity log of who did what.
- **TV status board** (`/board?token=…`) for a screen near the room.
- Mobile-friendly, dark UI, live refresh.

## Terminal commands

| Everyone | Bocal staff | Admin |
|---|---|---|
| `status` — room & key now | `today [date]` — all bookings | `role <login> <student\|staff\|admin>` |
| `slots [date] [duration]` | `key` — key status | |
| `book [date] <time> <duration>` | `key lock <login\|id>` — hand over | |
| `bookings` · `cancel <id>` | `key unlock` — key returned | |
| `strikes` — your strikes | `key log [n]` · `noshow <id>` | |
| `hours` · `rules` · `whoami` · `help` | `user <login>` — a student's record | |
| | `strike <login> <reason>` · `unstrike <id> <reason>` | |
| | `suspend <login> <days> <reason>` · `unsuspend <login>` | |

Dates: `today`, `tomorrow`, `mon`…`sun`, `24/12`, `2026-12-24`. Durations: `15m`, `30m`, `1h`, `1h30`.

## Quick start (development)

Requirements: **Node.js 22+** (with up-to-date time-zone data, see below),
**Docker** and **make**.

```bash
make setup      # .env, packages, PostgreSQL in Docker, tables, one room with Mon–Fri 09:00–18:00
make dev        # http://localhost:3000
```

Run `make` to see every command. Without make, the same steps are
`cp .env.example .env`, `npm install`, `docker compose up -d db`,
`npx prisma migrate deploy`, `npm run db:seed`, `npm run dev`.

With `DEV_AUTH=true` the login page shows a **development sign-in** (any login,
any role) so you can try everything before the 42 app exists. The dev
server only listens on `127.0.0.1`, and this sign-in never exists in a production build.

### Connect 42 sign-in

1. Create an app at <https://profile.intra.42.fr/oauth/applications> (scope: `public`).
2. Redirect URI: `${APP_URL}/api/auth/callback` (e.g. `http://localhost:3000/api/auth/callback`).
3. Put the UID / secret in `.env` as `FT_CLIENT_ID` / `FT_CLIENT_SECRET`.
4. Optional: run `npm run ft:campuses` and set `FT_CAMPUS_ID` to match the campus by id
   (otherwise it is matched by name, `FT_CAMPUS_NAME=Benguerir`).
5. Give the Bocal and admins their roles — list as many 42 logins as you need,
   separated by commas:
   ```
   ADMIN_LOGINS=login1,login2,login3
   STAFF_LOGINS=login4,login5
   ```
   Roles apply when the server starts and at every sign-in. 42 staff accounts
   are staff automatically. Admins can also change roles on the Users page or
   with the `role` terminal command.

### Time zone note

Morocco moved from UTC+1 to **UTC+0 on 20 September 2026**. Node.js builds with
older time-zone data show Moroccan times one hour off — the server prints a
warning if so. Check with `node -p process.versions.tz` (needs a 2026 release);
the Docker image is already up to date.

## Production (Docker)

Everything runs in containers: PostgreSQL, database setup, the app and,
optionally, Caddy for automatic HTTPS.

```bash
make init DOMAIN=room.example.org   # .env.production with generated secrets
                                    # → set the 42 credentials and ADMIN_LOGINS in it
make deploy                         # check, build, back up, migrate, start, wait until healthy
```

| | |
|---|---|
| `make status` · `make logs` | What is running, and its logs |
| `make update` | `git pull` + deploy (backs up first) |
| `make backup` · `make restore FILE=…` | Database backups in `backups/` |
| `make restart` · `make stop` · `make start` | After editing `.env.production`, or for maintenance |

The full guide (HTTPS options, backups with cron, restoring) is in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). See also the checklist in [SECURITY.md](SECURITY.md).

## Tests and checks

```bash
make check          # lint, types, tests, npm audit and a production build — what CI runs
make test           # just the tests (starts the database if needed)
```

`GET /api/health` returns `{"status":"ok"}` when the database and the background
job are fine (the Docker health check uses it).

CI runs all of these, plus a real `make deploy` with backup and restore, a
secret scan (gitleaks), static analysis (Semgrep, CodeQL) and Dependabot updates.

## Project structure

```
prisma/              schema, migrations (incl. hand-written DB constraints), seed
src/app/             pages (App Router), server actions, API routes
src/components/      UI: terminal, booking planner, status card, staff tools
src/lib/             business logic — booking rules, key lock/unlock, availability,
                     terminal commands, auth (42 OAuth + sessions), security
src/proxy.ts         per-request Content Security Policy
tests/               Vitest unit and integration tests
```

Product spec: [IDEA.md](IDEA.md) · Security model: [SECURITY.md](SECURITY.md) ·
Contributor/AI guide: [CLAUDE.md](CLAUDE.md)
