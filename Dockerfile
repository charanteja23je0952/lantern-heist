# Lantern Heist game server — production image (AWS ECS Express Mode / Fargate).
# Build from the repository root:  docker build -t lantern-heist-server .

# ---- build stage: compile engine, bots and server workspaces ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

# Workspace manifests first so `npm ci` is cached and reproducible.
COPY package.json package-lock.json tsconfig.base.json ./
COPY engine/package.json engine/package.json
COPY bots/package.json bots/package.json
COPY server/package.json server/package.json
COPY client/package.json client/package.json
COPY tools/package.json tools/package.json
RUN npm ci

COPY engine/src engine/src
COPY engine/tsconfig.json engine/tsconfig.json
COPY bots/src bots/src
COPY bots/tsconfig.json bots/tsconfig.json
COPY server/src server/src
COPY server/tsconfig.json server/tsconfig.json
RUN npx tsc -b engine bots server

# ---- runtime stage: production deps + compiled output only ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY engine/package.json engine/package.json
COPY bots/package.json bots/package.json
COPY server/package.json server/package.json
COPY client/package.json client/package.json
COPY tools/package.json tools/package.json
RUN npm ci --omit=dev

COPY --from=build /app/engine engine
COPY --from=build /app/bots bots
COPY --from=build /app/server server

USER node
EXPOSE 8080
# ECS injects PORT; the server binds 0.0.0.0 and honours process.env.PORT.
CMD ["node", "server/dist/index.js"]
