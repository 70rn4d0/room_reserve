# Room Reserve — the commands you need, in one place. Run `make` to list them.
#
#   Development: the app runs on your machine (hot reload), PostgreSQL in Docker.
#   Production:  everything runs in Docker (docker-compose.prod.yml), settings in .env.production.
#
# Needs: Docker with Compose v2, and Node.js 22+ for development.
# On Windows, run it from Git Bash or PowerShell with GNU make installed.

SHELL := /bin/sh
.DEFAULT_GOAL := help

# Windows: MSYS2's make sets HOME to its own folder (and, started from Git Bash,
# drops most Windows variables), so `docker compose` can lose its plugin and
# settings. Point Docker at its real settings and use the docker-compose program
# that Docker Desktop installs next to docker.exe.
ifneq ($(MSYSTEM)$(filter Windows_NT,$(OS)),)
ifeq ($(USERPROFILE),)
export USERPROFILE := $(shell powershell.exe -NoProfile -Command '[Environment]::GetFolderPath("UserProfile")' 2>/dev/null | tr -d '\r')
endif
export DOCKER_CONFIG ?= $(USERPROFILE)/.docker
COMPOSE ?= $(if $(shell command -v docker-compose 2>/dev/null),docker-compose,docker compose)
endif
COMPOSE ?= docker compose

ENV_FILE    ?= .env.production
BACKUP_DIR  ?= backups
BACKUP_KEEP ?= 30

DEV  := $(COMPOSE)
PROD := $(COMPOSE) -f docker-compose.prod.yml --env-file $(ENV_FILE)

.PHONY: help setup dev db db-stop migration studio test check \
        init check-env deploy update start stop restart status logs backup restore psql down

help: ## Show this list
	@awk 'BEGIN { FS = ":.*## " } \
		/^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } \
		/^[a-z][a-z-]*:.*## / { printf "  \033[36mmake %-11s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@echo

##@ Development — app on your machine, database in Docker

setup: ## First time: .env, packages, database, tables, the room
	@[ -f .env ] || { cp .env.example .env; echo "Created .env (set DEV_AUTH=true to sign in without 42)."; }
	npm install
	$(DEV) up -d --wait db
	npx prisma migrate deploy
	npm run db:seed
	@echo "Ready. Start the app with: make dev"

dev: db ## Start the app with hot reload on http://localhost:3000
	npm run dev

db: ## Start the development database
	$(DEV) up -d --wait db

db-stop: ## Stop the development database (data is kept)
	$(DEV) stop db

migration: db ## After editing prisma/schema.prisma: create a migration (NAME=add_something)
	npx prisma migrate dev $(if $(NAME),--name $(NAME))

studio: db ## Browse the development database in the browser
	npm run db:studio

test: db ## Unit and integration tests
	npm test

check: db ## Everything CI checks: lint, types, tests, audit, build
	npm run lint
	npm run typecheck
	npm test
	npm audit --audit-level=moderate
	npm run build

##@ Production — everything in Docker

init: ## Create .env.production with generated secrets (DOMAIN=room.example.org for HTTPS)
	@DOMAIN="$(DOMAIN)" sh scripts/prod/init-env.sh $(ENV_FILE)

check-env: ## Check .env.production for mistakes
	@sh scripts/prod/check-env.sh $(ENV_FILE)

deploy: check-env ## Build, back up, migrate and start — also the way to update
	$(PROD) build
	@if [ -n "$$($(PROD) ps --status running -q db 2>/dev/null)" ]; then $(MAKE) --no-print-directory backup; fi
	$(PROD) up -d --wait --remove-orphans
	@$(MAKE) --no-print-directory status

update: ## Get the latest code (git pull), then deploy
	git pull --ff-only
	@$(MAKE) --no-print-directory deploy

start: ## Start again after `make stop` (no rebuild)
	$(PROD) up -d --wait

stop: ## Stop everything (data is kept)
	$(PROD) stop

restart: ## Restart the app, e.g. after editing .env.production
	$(PROD) up -d --wait --force-recreate app

status: ## Containers, and the app's health check
	@$(PROD) ps
	@printf 'Health: '; $(PROD) exec -T app wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null && echo || echo "not reachable (is the app running? try: make logs SERVICE=app)"

logs: ## Follow the logs (SERVICE=app, db, migrate or caddy for one)
	$(PROD) logs -f --tail=200 $(SERVICE)

backup: ## Save the database to backups/ (keeps the newest BACKUP_KEEP)
	@mkdir -p $(BACKUP_DIR)
	@umask 077; file="$(BACKUP_DIR)/room-reserve-$$(date +%Y%m%d-%H%M%S).dump"; \
	if $(PROD) exec -T db sh -c 'pg_dump -U "$$POSTGRES_USER" -d "$$POSTGRES_DB" --format=custom' >"$$file" && [ -s "$$file" ]; then \
		echo "Backup saved: $$file"; \
	else \
		rm -f "$$file"; echo "Backup failed: is the database running? (make status)"; exit 1; \
	fi
	@ls -1t $(BACKUP_DIR)/room-reserve-*.dump | tail -n +$$(( $(BACKUP_KEEP) + 1 )) | while read -r old; do rm -f "$$old"; done

restore: ## Replace ALL data with a backup (FILE=backups/room-reserve-....dump)
	@[ -n "$(FILE)" ] && [ -f "$(FILE)" ] || { echo "Usage: make restore FILE=backups/room-reserve-YYYYMMDD-HHMMSS.dump"; exit 1; }
	@if [ "$(CONFIRM)" != "restore" ]; then \
		printf 'This replaces ALL current data with %s.\nType "restore" to continue: ' "$(FILE)"; read -r answer; \
		[ "$$answer" = "restore" ] || { echo "Cancelled."; exit 1; }; \
	fi
	@echo "First, a backup of the current data:"
	@$(MAKE) --no-print-directory backup
	$(PROD) stop app
	$(PROD) exec -T db sh -c 'pg_restore -U "$$POSTGRES_USER" -d "$$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction' <"$(FILE)"
	$(PROD) up -d --wait
	@echo "Restored $(FILE)."

psql: ## Open a SQL shell on the production database
	$(PROD) exec db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

down: ## Remove the containers (the database volume and backups are kept)
	$(PROD) down
