# Deployment

Two pieces must be deployed separately:

| Piece | Platform | Config |
| --- | --- | --- |
| Frontend (static SPA) | AWS Amplify Hosting | root `amplify.yml` |
| Game server (WebSocket + `/health`) | Render web service | root `render.yaml` blueprint |

## 1. WebSocket server (Render)

1. Render dashboard → **New → Blueprint** → connect this repo. Render reads `render.yaml`.
2. When prompted, set `ALLOWED_ORIGINS` to the exact production frontend origin,
   e.g. `https://main.d1234.amplifyapp.com` (no trailing slash, `https://` only).
3. Deploy. Render injects `PORT` automatically; the server binds it and serves
   `wss://<service>.onrender.com` plus `GET /health`.
4. Keep **instance count = 1** and **plan ≠ free** if you need the server always
   on (the free tier spins down after inactivity; rooms are in memory anyway).

Environment variables:

| Var | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | yes (`production`) | Rejects WS upgrades from unlisted origins when no allowlist is set |
| `ALLOWED_ORIGINS` | yes in production | Comma-separated allowed `Origin` headers |
| `PORT` | injected | Render assigns it; locally defaults to 8080 |
| `NODE_VERSION` | optional | Pinned to 22 in `render.yaml` |

Graceful shutdown: on `SIGTERM`/`SIGINT` the server closes all rooms and sockets,
then exits (10 s force-exit fallback). Deploys and restarts are safe.

## 2. Frontend (Amplify)

1. Amplify app → connect repo → build settings already come from `amplify.yml`
   (`npm ci` → `npm run build` → `client/dist`).
2. App settings → **Environment variables** → add:
   `VITE_WS_URL = wss://<your-render-service>.onrender.com`
   (must be `wss://`, never `ws://` in production).
3. Redeploy. The value is inlined at build time; `?ws=` still overrides locally.

The client is a single-page app with no path routing, so no SPA rewrite rules
are needed — refreshes work as-is.

## 3. Local development (unchanged)

- `npm run dev:server` → `ws://localhost:8080` (origin check permissive outside production)
- `npm run dev:client` → open with `?ws=ws://localhost:8080` or set `VITE_WS_URL`

## Operational limitations (by design)

- **Rooms are in memory.** A server restart or redeploy wipes every room,
  match and reconnect token. Clients see the socket close and must re-create/join.
- **Exactly one instance.** Never scale horizontally; rooms are not shared
  between processes.
- **Idle rooms expire** ~15 min after last activity (`reapIdle`), and closed
  (finished-match) rooms are reaped the same way.
- **Health check:** `GET https://<host>/health` → `{ ok, rooms, configVersion }`.
  Render uses it automatically (`healthCheckPath: /health` in `render.yaml`).
- **Changing env vars:** Render/Amplify dashboard → environment variables →
  redeploy. `ALLOWED_ORIGINS` changes take effect on server restart; `VITE_WS_URL`
  requires an Amplify rebuild.

## Security posture (already implemented)

- WS origin allowlist enforced; production fails closed without `ALLOWED_ORIGINS`.
- Per-IP (30/min) and per-connection (10) room attempt limits; 5 invalid-message
  limit per socket.
- Reconnect tokens are per-seat secrets, never broadcast; replaced sockets are
  closed server-side.
- Match seeds never cross the wire (`publicMatch`); views are role-sanitised.
- No debug endpoints; `/health` exposes only room count and config version.
