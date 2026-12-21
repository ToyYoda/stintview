# Build from the repository root: docker compose -f apps/cloud/selfhost/compose.yaml build
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @stintview/cloud... --filter @stintview/planner-web...
RUN pnpm --filter @stintview/planner-web build && cd apps/cloud && node selfhost/bundle.mjs /out

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data BACKUP_DIR=/backup
# workerd checks outgoing TLS (Discord, Web Push) against the system certificate store, which the slim image lacks.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund miniflare@4.20260730.0 && mkdir -p /data /backup && chown node:node /data /backup
COPY --from=build /out ./
USER node
EXPOSE 8797
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD ["node","-e","fetch('http://127.0.0.1:8797/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.mjs"]
