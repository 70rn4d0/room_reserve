# syntax=docker/dockerfile:1
# Production image. Two runnable targets:
#   migrate — applies database migrations, then exits
#   run     — the Next.js server (default)
# Both run as the unprivileged `node` user.

FROM node:25-alpine AS deps
WORKDIR /app
# The postinstall script runs `prisma generate`, which needs the schema.
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# One-shot database setup (see docker-compose.prod.yml): applies migrations, then
# seeds the room, key and default hours if they don't exist yet. Safe to repeat.
FROM node:25-alpine AS migrate
WORKDIR /app
# The container's filesystem is read-only: npm may only write to /tmp.
ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_CACHE=/tmp/.npm
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=deps --chown=node:node /app/src/generated ./src/generated
COPY --chown=node:node package.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
USER node
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed"]

FROM node:25-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
