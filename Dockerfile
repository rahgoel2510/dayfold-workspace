# syntax=docker/dockerfile:1.7
#
# Dayfold web build. The desktop (Tauri) app is not containerised: it needs a GUI.
#
#   docker build -t dayfold .                       # production image (nginx, port 8080)
#   docker build --target test -t dayfold-test .    # lint + typecheck + unit tests
#   docker build --target e2e  -t dayfold-e2e  .    # image that runs the browser tests (Playwright)
#   docker run --rm --ipc=host dayfold-e2e         # run them
#   docker run --rm -p 8080:8080 dayfold
#
# Node and Playwright versions are pinned so the same tests run on a laptop, in WSL and in CI.

ARG NODE_VERSION=22.12
ARG PLAYWRIGHT_VERSION=1.65.1

# ---- dependencies (cached until a manifest changes) ----------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /repo
ENV CI=true npm_config_update_notifier=false npm_config_fund=false
COPY package.json package-lock.json ./
COPY app/package.json app/
COPY app/mcp-servers/outlook-local/package.json app/mcp-servers/outlook-local/
COPY app/server/package.json app/server/
RUN --mount=type=cache,target=/root/.npm npm ci

# ---- lint, typecheck, unit tests ----------------------------------------------
FROM deps AS test
COPY . .
RUN npm run check

# ---- production bundle ---------------------------------------------------------
FROM deps AS build
COPY . .
RUN npm run build -w @dayfold/app

# ---- browser end-to-end tests (browsers come preinstalled in this image) -------
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-jammy AS e2e
WORKDIR /repo
ENV CI=true npm_config_update_notifier=false npm_config_fund=false
COPY package.json package-lock.json ./
COPY app/package.json app/
COPY app/mcp-servers/outlook-local/package.json app/mcp-servers/outlook-local/
COPY app/server/package.json app/server/
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
WORKDIR /repo/app
CMD ["npx", "playwright", "test"]

# ---- runtime: static files behind nginx, non-root, port 8080 --------------------
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
