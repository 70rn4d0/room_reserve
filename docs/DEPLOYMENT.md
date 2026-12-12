# Deploying Room Reserve

Everything runs in Docker: PostgreSQL, a one-shot database setup (migrations and
the room), the app, and optionally Caddy for automatic HTTPS. The `Makefile`
wraps every command, so a deployment is `make init`, one edit, `make deploy`.

## What you need

- A Linux server (or any machine) with **Docker** and the **Compose plugin**, `make` and `git`.
  1 CPU and 1 GB of RAM are enough; building the image needs about 2 GB.
- An address students will open, such as `room.1337.ma`, served over **HTTPS**.
  Sign-in cookies are only safe over HTTPS.
- A **42 OAuth app** (see the README). Its redirect URI must be
  `https://<your address>/api/auth/callback`. Add this to the same 42 app, or
  create a separate one for production.

## First deployment

```bash
git clone https://github.com/70rn4d0/room_reserve.git && cd room_reserve

make init DOMAIN=room.1337.ma   # creates .env.production with generated secrets
nano .env.production            # set FT_CLIENT_ID, FT_CLIENT_SECRET, FT_CAMPUS_ID=21, ADMIN_LOGINS
make deploy
```

`make deploy` checks `.env.production`, builds the images, backs up the database
(if it is already running), applies migrations, creates the room on the first
run, starts everything, and waits until the app reports healthy. It stops at
the first error: if the build fails, nothing changes; if a migration fails, the
app is not replaced, and the backup made just before is in `backups/`.

Then sign in with 42 using a login listed in `ADMIN_LOGINS`: you are an admin.
Set the opening hours and the rules from the staff pages.

## HTTPS: pick one

**A. Caddy, included (simplest).** `make init DOMAIN=…` sets it up:
`COMPOSE_PROFILES=https`, `APP_URL=https://<DOMAIN>`, `TRUST_PROXY=true`. Caddy
gets and renews a Let's Encrypt certificate on its own. The domain's DNS must
point to the server, and ports 80 and 443 must be open.

On a school network that the internet cannot reach, Let's Encrypt cannot
verify the domain. Add `tls internal` to `docker/Caddyfile` (see the comment
there) and install Caddy's root certificate on the school's computers, or use B.

**B. Your own reverse proxy** (nginx, Traefik, the school's load balancer).
Leave `COMPOSE_PROFILES` and `DOMAIN` empty. The app listens on
`127.0.0.1:3000`; change `APP_BIND` and `APP_PORT` if the proxy runs on
another machine. Forward to it, set `APP_URL=https://…` and `TRUST_PROXY=true`.
The proxy must **replace** any `X-Forwarded-For` header sent by the client, not
add to it.

## Everyday commands

| Command | What it does |
|---|---|
| `make status` | Containers and the health check |
| `make logs` | Follow all logs (`make logs SERVICE=app` for one service) |
| `make update` | `git pull`, then `make deploy` |
| `make restart` | Recreate the app, e.g. after editing `.env.production` |
| `make stop` / `make start` | Stop everything, then start it again (data is kept) |
| `make backup` | Save the database to `backups/` |
| `make restore FILE=backups/….dump` | Replace all data with a backup (it backs up the current data first) |
| `make psql` | SQL shell on the production database |
| `make down` | Remove the containers; the database volume stays |

## Backups

`make backup` writes a compressed dump to `backups/`. Only you can read it, and
the 30 newest are kept (`BACKUP_KEEP=…` to change that). `make deploy` also
makes one before each update. Run it every night with cron:

```cron
0 3 * * * cd /srv/room_reserve && make backup >> backups/cron.log 2>&1
```

Backups contain logins, names and booking history. Copy them off the server,
for example to the school's storage, and keep them private.

To restore one: `make restore FILE=backups/room-reserve-YYYYMMDD-HHMMSS.dump`.
It asks you to type `restore`. Add `CONFIRM=restore` to skip the question in scripts.

## How it is protected

- The database has **no published port** and sits on an internal Docker network
  with no internet access. Only the app and the setup container can reach it.
- App and setup containers: non-root user, read-only filesystem, all Linux
  capabilities dropped, `no-new-privileges`.
- `.env.production` is never committed, never copied into an image, and is
  created readable by its owner only.
- Container logs are rotated (5 × 10 MB per container).
- CI runs this deployment (`make deploy`, backup and restore) on every pull request.

See [SECURITY.md](../SECURITY.md) for the full model.

## Deleting everything

Removing the data is deliberately not a `make` command. If you really mean it:

```bash
make backup                                   # just in case
docker compose -f docker-compose.prod.yml --env-file .env.production down --volumes
```
