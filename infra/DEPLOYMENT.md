# Deployment

## Production status

| Item | Value |
| --- | --- |
| Frontend | AWS Amplify Hosting, auto-deploys from `main` — https://lantern-heist.amplify.app/ |
| Backend | ECS Express Mode service `lantern-heist-server`, cluster `default`, Fargate, **1 task** |
| Region | `ap-south-2` (Hyderabad) |
| Image registry | Amazon ECR repository `lantern-heist-server` (`linux/amd64`, tagged with the Git commit SHA) |
| Image publishing | GitHub Actions (`.github/workflows/publish-server-image.yml`) using an IAM role via OIDC; no stored AWS keys |
| Logs | Amazon CloudWatch |
| Amplify variable | `VITE_WS_URL=wss://<ecs-express-domain>` |
| Health check | `GET /health` → `{"ok":true,"rooms":N,"configVersion":"3.2.0"}` |

The workflow only **builds and pushes** the image to ECR. Rolling that image out to the ECS service is a separate step, and
should only be done when `/health` reports `"rooms":0`.

Two pieces must be deployed separately:

| Piece | Platform | Config |
| --- | --- | --- |
| Frontend (static SPA) | AWS Amplify Hosting | root `amplify.yml` |
| Game server (WebSocket + `/health`) | **AWS ECS Express Mode (Fargate)** — production | root `Dockerfile` |
| (alternative) Game server | Render web service | root `render.yaml` blueprint |

The game server is a single-instance, in-memory Node.js process. It must run
**exactly one task** at all times — see "Operational limitations" below.

---

## 1. ECS Express Mode (production)

### Build the image

```bash
docker build -t lantern-heist-server .
docker run --rm -p 8080:8080 \
  -e NODE_ENV=production \
  -e ALLOWED_ORIGINS=https://<your-amplify-domain> \
  lantern-heist-server
```

The image is multi-stage: it compiles `engine`, `bots` and `server` with the
root lockfile (`npm ci`), then ships only production dependencies and
`dist/` output. It runs as the unprivileged `node` user, listens on
`0.0.0.0:$PORT` (ECS injects `PORT`), and handles `SIGTERM`/`SIGINT` by closing
all rooms and sockets before exiting.

### Push to ECR

```bash
aws ecr create-repository --repository-name lantern-heist-server
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker tag lantern-heist-server:latest <account>.dkr.ecr.<region>.amazonaws.com/lantern-heist-server:latest
docker push <account>.dkr.ecr.<region>.amazonaws.com/lantern-heist-server:latest
```

(Or let ECS Express Mode build from the Dockerfile in the repo directly.)

### Create the service

ECS console → **Express Mode** → create a service from the ECR image (or the
repo Dockerfile):

- **Task count / desired tasks: 1** — mandatory. Rooms live in memory; a second
  task would split players across isolated room tables.
- **Container port:** the port the app listens on (the container honours the
  `PORT` env var ECS injects; expose the same port in the task definition).
- **Health check:** `GET /health` → `{"ok":true,"rooms":N,"configVersion":"…"}`.
  It exposes only room count and config version — no player data.
- **Environment variables:**

  | Var | Value |
  | --- | --- |
  | `NODE_ENV` | `production` |
  | `ALLOWED_ORIGINS` | exact Amplify origin, e.g. `https://main.d1234.amplifyapp.com` (no trailing slash) |
  | `PORT` | injected by ECS |

- **IAM:** the Express Mode wizard creates the task/execution roles; no extra
  permissions are needed — the container makes no AWS API calls.
- **HTTPS/WSS:** Express Mode provisions an HTTPS load balancer and a public
  URL automatically. WebSocket upgrade traffic passes through; clients connect
  to `wss://<generated-domain>`.

### Load-balancer idle timeout & heartbeat

The generated ALB idle timeout defaults to 60 s. The server pings every WebSocket
client every **25 s** and terminates sockets that miss a pong, so idle-timeout
kicks are harmless — but set the target-group / ALB idle timeout to at least
**120 s** for margin. Do not disable it; it is the first line of defence against
half-open connections.

### Amplify `VITE_WS_URL`

Amplify app → App settings → **Environment variables**:

```
VITE_WS_URL = wss://<your-ecs-express-domain>
```

Redeploy. The value is inlined into the client bundle at build time; `?ws=`
still overrides it for local development.

### Deployment overlap warning

ECS Express Mode performs **canary deployments**: it may briefly run the new
task alongside the old one. During that window two server processes exist and
rooms are NOT shared between them — players connected to different tasks cannot
see each other, and a match can be split mid-game. Setting desired count to 1
does **not** guarantee zero overlap.

**Deploy only when no matches are in progress** (e.g. off-peak), and warn
players that a deploy may disconnect active games. After the old task drains,
all rooms reset anyway because state is in memory.

---

## 2. Render (alternative, retained)

`render.yaml` at the repo root is a working blueprint: Node 22 web service,
`npm ci && npx tsc -b engine bots server`, `node server/dist/index.js`,
`healthCheckPath: /health`, `NODE_ENV=production`, and `ALLOWED_ORIGINS`
prompted at deploy (`sync: false`). Render injects `PORT` automatically.

Same rules apply: exactly one instance, in-memory rooms, deploy during quiet
periods.

---

## 3. Local development (unchanged)

- `npm run dev:server` → `ws://localhost:8080` (origin check permissive outside production)
- `npm run dev:client` → open with `?ws=ws://localhost:8080` or set `VITE_WS_URL`

## Operational limitations (by design)

- **Rooms are in memory.** Any restart, redeploy, crash or task replacement
  wipes every room, match and reconnect token. Clients see the socket close
  and must re-create/join.
- **Exactly one instance.** Never scale horizontally; rooms are not shared
  between processes, and canary overlap splits the player base (see above).
- **Idle rooms expire** ~15 min after last activity (`reapIdle`); closed
  (finished-match) rooms are reaped the same way.
- **Health check:** `GET https://<host>/health` → `{ ok, rooms, configVersion }`.
- **Changing env vars:** ECS task definition / Amplify console → redeploy.
  `ALLOWED_ORIGINS` takes effect on task restart; `VITE_WS_URL` requires an
  Amplify rebuild.

## Security posture (already implemented)

- WS origin allowlist enforced; production fails closed without `ALLOWED_ORIGINS`.
- Per-IP (30/min) and per-connection (10) room attempt limits; 5 invalid-message
  limit per socket.
- WebSocket heartbeat every 25 s; unresponsive sockets are terminated.
- Reconnect tokens are per-seat secrets, never broadcast; replaced sockets are
  closed server-side.
- Match seeds never cross the wire (`publicMatch`); views are role-sanitised.
- No debug endpoints; `/health` exposes only room count and config version.