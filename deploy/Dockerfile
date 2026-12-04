# syntax=docker/dockerfile:1
# Build from the repository root:  docker compose -f deploy/docker-compose.yml build
# Behind a TLS-intercepting proxy (common on university networks), pass its CA certificate:
#   docker build --secret id=extra_ca,src=/path/to/proxy-ca.crt -f deploy/Dockerfile .

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/policy/package.json packages/policy/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --ignore-scripts
COPY . .
RUN npm run build -w @elochair/web && npm run build -w @elochair/server

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/policy/package.json packages/policy/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --omit=dev --ignore-scripts -w @elochair/server && npm cache clean --force
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/server/drizzle apps/server/drizzle
# The pictures of the pages the repository holds for conferences (spec 06): the `load-page`
# command reads them from beside the server's code (apps/server/src/pageAssets.ts).
COPY --from=build /app/apps/server/assets apps/server/assets
COPY --from=build /app/apps/web/dist apps/web/dist
# Where the files people add to proposals are kept, once FILES_DIR names it (docker-compose.yml
# does, and mounts a volume there). Made here and given to the user the app runs as, so that a
# new volume mounted on it begins as theirs; readable by the backup service, which is another
# user and mounts it read-only. The pictures are decoded by sharp, whose own build of libvips
# comes with it from npm: no system package is needed for it.
RUN mkdir -p /data/files && chown node:node /data/files && chmod 755 /data/files
ENV WEB_DIST=/app/apps/web/dist \
    MIGRATIONS_DIR=/app/apps/server/drizzle \
    PUBLIC_HOST=0.0.0.0 \
    PUBLIC_PORT=8080 \
    INTERNAL_HOST=0.0.0.0 \
    INTERNAL_PORT=8081
USER node
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/main.js"]
