# Security Policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately through GitHub: **Security → Report a vulnerability** on this
repository (private vulnerability reporting). Include what you found, how to
reproduce it, and the impact you expect. You will get an answer within 7 days.

## Supported versions

Only the latest version on `main` receives security fixes.

## How the app is protected

| Area | Protection |
|------|------------|
| Sign-in | 42 Intra OAuth2 only, with a random `state` checked in constant time. Only active users whose **primary** campus is 1337 Benguerir are accepted. The dev sign-in requires `DEV_AUTH=true`, a non-production build, **and** a request to `localhost`; the dev server listens on `127.0.0.1` only (never use `-H 0.0.0.0` with `DEV_AUTH=true`). |
| Sessions | 256-bit random tokens; only their SHA-256 hash is stored. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` + `__Host-` prefixed when served over HTTPS. 7-day expiry, removed on sign-out. |
| Authorization | Every server action, API route and service re-checks the role on the server (`requireUser`, `assertRole`). Students can only cancel their own bookings; only staff can lock/unlock the key. Staff can manage students only; only admins can manage staff or change roles; nobody can change their own account; the last admin cannot be demoted. |
| CSRF | Server Actions use Next.js origin checks; API routes that change state reject requests whose `Origin`/`Referer` is not this site. |
| XSS | React escaping everywhere (no `dangerouslySetInnerHTML`), a per-request **nonce-based Content Security Policy** (`strict-dynamic`), and avatars only from `cdn.intra.42.fr`. Login errors are fixed codes, never text from the URL. |
| Clickjacking & headers | `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, strict `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, HSTS when served over HTTPS. |
| Abuse | Per-user rate limits on terminal commands and actions, per-IP limits on sign-in. `X-Forwarded-For` is only trusted with `TRUST_PROXY=true`. |
| Data integrity | Double booking is impossible at the database level (PostgreSQL exclusion constraint). The key log and the management audit trail (`AuditEvent`: roles, suspensions, strikes, rules, hours) are append-only (triggers block `UPDATE`/`DELETE`). Removed strikes are kept and marked, never deleted. All queries are parameterized (Prisma). |
| Privacy | Public views show only the 42 login. The TV board is off unless `BOARD_TOKEN` (24+ chars) is set. Emails are never shown. |
| Reliability | A background job (idempotent, safe on several servers) releases no-show bookings. Error pages never show server details. `GET /api/health` reports only `ok`/`unavailable` and drives the Docker health check. |
| Containers | App and database setup run as the non-root `node` user, read-only filesystem, all capabilities dropped, `no-new-privileges`. In production, Postgres has no published port and sits on an internal network without internet access; the app listens on `127.0.0.1` behind HTTPS. Logs are rotated. |
| Supply chain | CI runs `npm audit`, gitleaks (secrets), Semgrep and CodeQL (static analysis). Dependabot keeps npm, Actions and Docker images up to date. |

## Deployment checklist

- Create the settings with `make init` and deploy with `make deploy`: it refuses to
  deploy with missing 42 credentials, example passwords or plain-HTTP addresses.
- Serve the app over **HTTPS** and set `APP_URL=https://…` (enables secure cookies and HSTS).
- Use a strong `POSTGRES_PASSWORD`; never reuse the example values (`make init` generates one).
- Keep `DEV_AUTH=false` (it is ignored in production builds anyway).
- Keep `FT_CLIENT_SECRET` only in `.env.production` on the server — never commit it.
- Back up every night (`make backup` from cron) and keep the dumps private: they
  contain logins, names and booking history. Never commit them (`backups/` is ignored).
- Behind a reverse proxy, set `TRUST_PROXY=true` so rate limits use the real client IP.
- Running several app instances? Move rate limiting to a shared store (e.g. Redis).
