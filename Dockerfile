FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@11.15.1
COPY package.json tsconfig.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS backend
RUN pnpm install --filter api... --filter seatflow --frozen-lockfile
COPY apps/api apps/api
RUN pnpm db:generate && pnpm --filter api build

FROM base AS api
COPY --from=backend /app /app
WORKDIR /app/apps/api
ENV NODE_ENV=production
USER node
CMD ["node","dist/main.js"]

FROM base AS frontend
RUN pnpm install --filter web... --filter seatflow --frozen-lockfile
COPY apps/web apps/web
ENV STANDALONE=1 API_ORIGIN=http://api:4200 SITE_URL=https://seatflow.seungjuh.com
RUN pnpm --filter web build

FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production STANDALONE=1 NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3200
COPY --from=frontend --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=frontend /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=frontend /app/apps/web/public ./apps/web/public
USER node
CMD ["node","apps/web/server.js"]
