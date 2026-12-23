# API image (also runs the worker: `node dist/worker.js`). Build from the repo
# root, because the API depends on workspace packages:
#
#   docker build -f apps/api/Dockerfile -t salon-api .
#
# The type-checking build needs ~1 GB of memory (the generated Prisma client),
# so it runs here, on the CI runner, not on the host that serves the API. The
# image holds no secrets and does not run migrations: the deploy workflow runs
# `prisma migrate deploy` before the new image receives traffic.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV CI=true \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# pnpm at the version pinned by package.json#packageManager
RUN corepack enable
WORKDIR /repo

# --- Build: all dependencies, then shared + API ---------------------------------
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter "@salon/api..."
RUN pnpm --filter "@salon/api..." build

# --- Production dependencies only ---------------------------------------------
FROM base AS prod-deps
COPY . .
# --ignore-scripts: the API's postinstall runs `prisma generate`, but the client
# is already compiled into dist and the Prisma CLI is a dev dependency.
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@salon/api..."

# --- Runtime --------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app

# Same layout as the workspace, so pnpm's relative symlinks keep resolving.
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build /repo/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /repo/packages/shared/dist ./packages/shared/dist
COPY --from=prod-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/package.json ./apps/api/package.json
COPY --from=build /repo/apps/api/dist ./apps/api/dist

USER node
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/main.js"]
