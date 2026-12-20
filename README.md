# Lantern Heist

**A two-player stealth game of hidden information and bluffing, played on a snowy winter night. One player is the Thief. The other is the Guard. Both move at the same time, and neither can see the whole board.**

| | |
| --- | --- |
| **Play it** | https://lantern-heist.amplify.app/ |
| **Demo video** | https://youtu.be/_O8KGoBgz0g |
| **Writeup** | [docs/writeup.md](docs/writeup.md) |
| **Built for** | WeMakeDevs × AWS Builder Center — Winter Hacks 2026 |

No install and no account. Open the link and play a bot straight away, or tap **Play With a Friend**, create a private room and send the invitation code to a friend anywhere.

---

## The game

Winter nights are long, and a quick two-person game is a good way to spend one. Lantern Heist plays in about five minutes and works on a phone.

- **Thief** — sneak to a chest and pick its lock for 4 turns in a row. You can set off up to 2 decoy alarms to send the Guard the wrong way.
- **Guard** — end a turn on or next to the Thief. You can also **Leap** 2 tiles in a straight line, then you need a turn to recover.
- **Lanterns** let you see further, but your exact tile glows on your opponent's screen for that turn.
- **Alarms** tell the Guard roughly where the Thief is, but the Guard cannot tell a real alarm from a decoy.
- **Fog of war** — you only see what is near you. Ground you have already seen stays dimly drawn.
- A match is two rounds and you **swap roles** between them. A tied match goes to sudden death. After each round you watch a replay showing both paths and which alarms were real.

### Ways to play

| Mode | What it is |
| --- | --- |
| **vs Bot** | Four opponents: Rookie, Sprinter, Hunter, Trickster. Runs entirely in your browser. |
| **Play With a Friend** | Private room with an invitation code. Both players ready up and the host starts. Real-time over WebSockets. |
| **Watch a demo** | A bot plays your side so you can see how a round flows. |

### Controls

| Input | Action |
| --- | --- |
| Tap / click a lit tile | Plan a move (Guard: tap a cyan landing tile to Leap) |
| `W A S D` / arrow keys | Plan a move (Guard: press the same direction twice to Leap) |
| `Q` | Lantern |
| `E` | Pick the lock (Thief, next to a chest) |
| `1` `2` `3` | Decoy alarm at chest A / B / C (Thief) |
| `Space` | Wait |
| `Enter` | Lock in |
| `Esc` / `Backspace` | Clear the selection |

Settings (sound, 8-second turn timer, zoom camera, reduce motion) are under the `?` button. The game is fully playable from the keyboard.

---

## How it runs on AWS

```mermaid
flowchart LR
    P1[Player 1 browser] -->|HTTPS| AMP
    P2[Player 2 browser] -->|HTTPS| AMP
    AMP[AWS Amplify Hosting<br/>static client] -.served to.-> P1
    P1 <-->|WSS| ALB
    P2 <-->|WSS| ALB
    ALB[Application Load Balancer] --> ECS[Amazon ECS Express Mode<br/>AWS Fargate task<br/>Node.js game server]
    ECS --> ENG[Shared game engine]
    ECS --> CW[Amazon CloudWatch Logs]
    GH[GitHub Actions] -->|OIDC role, no stored keys| ECR[Amazon ECR]
    ECR --> ECS
    GH -->|push to main| AMP
```

| AWS service | What it does here |
| --- | --- |
| **AWS Amplify Hosting** | Builds and hosts the browser client. Redeploys automatically on every push to `main`. |
| **Amazon ECS Express Mode on AWS Fargate** | Runs the Node.js WebSocket server that is the single source of truth for every online match. No servers to manage. |
| **Application Load Balancer** | Gives the game server a public HTTPS / secure-WebSocket endpoint. Created by Express Mode. |
| **Amazon ECR** | Stores the server's Docker image (`linux/amd64`, tagged with the Git commit SHA). |
| **AWS IAM (OIDC federation)** | GitHub Actions assumes a role to push images. There are no long-lived AWS access keys. |
| **Amazon CloudWatch** | Server logs and deployment visibility. |

Region: `ap-south-2` (Hyderabad).

### Why the server is authoritative

Hidden information is the whole game, so the client is never trusted with it.

- The server runs the full game state. Clients only receive a **role-specific `View`**, never the full `GameState`.
- Both players lock in a move each turn. The server resolves them **simultaneously**, so neither side can react to the other.
- The map seed never leaves the server, because it could be used to rebuild hidden tiles.
- Reconnect tokens are per-seat secrets. Refreshing the page or losing signal puts you back in the same match.
- Origin allow-list, per-IP and per-connection rate limits, invalid-message limits and a 25-second heartbeat protect the public endpoint.

The same engine runs in the browser for bot matches and on the server for online matches, so the rules cannot drift apart.

---

## Repository layout

| Folder | Purpose |
| --- | --- |
| `engine/` | Pure TypeScript rules engine: map generation, simultaneous turn resolution, match flow, view sanitising. No DOM or Node-only APIs. |
| `bots/` | Opponent strategies. They read only a `View`, never the game state. Also the in-browser local session. |
| `server/` | Authoritative WebSocket server: rooms, lobby, timers, reconnects, rematches. |
| `client/` | Vite + TypeScript browser client. Canvas-drawn board, no UI framework. |
| `tools/` | Bot-vs-bot balance simulation and smoke test. |
| `infra/` | [Deployment guide](infra/DEPLOYMENT.md) for AWS. |
| `docs/` | [Writeup](docs/writeup.md), [rules spec](docs/Lantern_Heist_Rules_Spec_v3_2.md), [client/server contract](docs/contract.md), [balance reports](docs/balance/). |
| `.github/workflows/` | CI (typecheck, tests, smoke) and the image build and push to ECR. |

---

## Run it locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev:client          # bot matches at the URL Vite prints
```

To test online rooms locally, use two terminals:

```bash
npm run dev:server          # ws://localhost:8080  (origin check is relaxed outside production)
npm run dev:client          # then open two tabs with  ?ws=ws://localhost:8080  on the URL
```

Other commands:

```bash
npm run typecheck
npm test                    # engine, bots and server tests
npm run build               # engine, bots, server and the static client in client/dist/
npm run sim                 # bot-vs-bot balance simulation (see: npm run sim -- --help)
npm run smoke               # 200-match smoke test
```

### Deploy your own

See [infra/DEPLOYMENT.md](infra/DEPLOYMENT.md). In short: build the root `Dockerfile`, push it to ECR, run it on ECS Express Mode with **one** task, set `ALLOWED_ORIGINS` to your Amplify origin, then set `VITE_WS_URL=wss://<your-service-domain>` in Amplify and rebuild.

---

## Testing and verification

- **164 automated tests pass:** engine 92, bots 38, server 34 (`npm test`). The server suite covers room security, hidden-information sanitising, reconnects and rematches.
- **Production protocol check** against the live AWS deployment: 19 checks passed, including a full online match of about 90 synchronised turns, 22 Guard Leaps, round transitions with role swapping, rematch, and disconnect / token reconnect. It also confirmed that origin restrictions work, a third player is rejected, and neither role is ever sent hidden data.
- **Production browser check** with independent browser contexts: 11 checks passed, covering room creation and joining through the real UI, ready and start, role-specific screens, refresh and reconnect into the same match, invalid-code feedback, and no console errors.

Not yet verified: long soak tests, large-scale concurrency, and behaviour during a deployment overlap.

---

## Known limitations

These are deliberate first-release choices, not hidden bugs.

- **Rooms live in server memory.** A server restart or redeploy ends active rooms and invalidates reconnect tokens. There is no Redis or database yet.
- **One server task only.** Rooms are not shared between instances, so the service runs exactly one task. ECS Express Mode deployments can briefly overlap old and new tasks, so deploys should happen when no matches are active.
- Idle rooms expire after about 15 minutes.

**Future work:** move room state to a shared store (for example Amazon ElastiCache for Redis) so the server can scale horizontally and survive restarts, and add ranked matchmaking.

---

## Balance

Bot-vs-bot simulations are in [`docs/balance/`](docs/balance/). The most recent full report ([`latest.md`](docs/balance/latest.md)) was run on config **v3.1.0**, before the Guard Leap was added in v3.2.0. The overall Guard / Thief split there was 53.3% / 46.7%. Treat it as a baseline, because Leap has not been re-simulated.

---

## AI tools used

ChatGPT and Devin helped with coding.

## Credits

All art is drawn in code and all sound is synthesised in the browser. The only external assets are the Inter and Fraunces fonts, loaded from Google Fonts at runtime (both SIL Open Font License). See [client/public/assets/CREDITS.md](client/public/assets/CREDITS.md).

## License

[MIT](LICENSE) © 2026 Charan Teja Siriprolu, Nukala Sree Vaayu