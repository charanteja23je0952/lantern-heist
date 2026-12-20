# Lantern Heist — Project Writeup

**Live:** https://lantern-heist.amplify.app/ · **Code:** https://github.com/charanteja23je0952/lantern-heist · **Video:** https://youtu.be/_O8KGoBgz0g

Built for Winter Hacks 2026 (WeMakeDevs × AWS Builder Center).

## The problem

Winter is when people spend long evenings indoors, and a lot of those evenings are spent trying to find something to do with a friend who is not in the same room. Most quick online games are either luck-based or need a lot of setup: accounts, downloads, matchmaking queues.

Lantern Heist is a short, social game for two people that needs only a link. It plays in about five minutes on a phone, and the winter-night setting (snowy pines, lantern light, fog) is part of the mood. The mechanic is bluffing: you are always guessing what the other person knows.

**Who it is for:** two friends who want something quick and tense to play together, wherever they are, with nothing to install.

## The game in one paragraph

One player is the Thief and the other is the Guard, on a 15×15 snowy grid. Each turn both players secretly choose an action and lock it in, and the server resolves both at once. The Thief must pick a chest's lock for 4 consecutive turns; the Guard must end a turn on or next to the Thief. The Thief can trigger decoy alarms; the Guard sees an alarm but cannot tell if it is real. Lanterns extend your sight but reveal your position to the opponent. The Guard can Leap two tiles in a straight line, then has to recover for a turn. Players swap roles after round one, and every round ends with a replay that reveals both paths and which alarms were real.

## What I built

- **Rules engine** (`engine/`): pure TypeScript for map generation, simultaneous turn resolution, match flow and view sanitising. It has 92 tests.
- **Strategic bots** (`bots/`): four opponents. The strongest (Hunter) keeps a probabilistic belief about where the Thief might be, rejects alarms it can prove are fake, and times its lanterns. Bots only ever see a `View`, the same information a human gets. 38 tests.
- **Online multiplayer server** (`server/`): private rooms with invitation codes, a two-player lobby with ready-up, server-authoritative simultaneous turns, turn and reveal timers, round transitions with role swapping, mutual rematch, and disconnect handling with token-based reconnection. 34 tests.
- **Browser client** (`client/`): Vite + TypeScript with a canvas-drawn board and no UI framework. It has fog of war with remembered terrain, a last-seen ghost with a growing reach ring, footstep and early-ping cues, tap and keyboard controls, an 8-second turn timer, a zoom camera, a post-round replay, and a shareable result card. It supports reduced motion and keyboard-only play, and the layout works on phones.
- **Balance tooling** (`tools/`): bot-vs-bot simulation used to tune the rules.

### Hidden information is a security property

The whole game depends on each player not knowing certain things, so the design treats the client as untrusted:

1. The server holds the only copy of the full game state.
2. Each client receives a role-specific `View` built by the engine. The Thief's `View` contains data the Guard's never does, and vice versa.
3. The map seed is never sent, because it could rebuild hidden tiles.
4. Per-seat reconnect tokens are secret and never broadcast.
5. In production, the WebSocket origin is restricted, and connections are rate limited and heartbeat-checked.

## Where AWS fits

| Service | Role |
| --- | --- |
| **AWS Amplify Hosting** | Hosts the client and redeploys on every push to `main`. The WebSocket address is injected at build time as `VITE_WS_URL`. |
| **Amazon ECS Express Mode (AWS Fargate)** | Runs the authoritative Node.js server as a managed container, with no servers to patch. |
| **Application Load Balancer** | Provides the public HTTPS and WSS endpoint (created by Express Mode). |
| **Amazon ECR** | Stores the server image, tagged by Git commit SHA. |
| **AWS IAM with GitHub OIDC** | GitHub Actions builds and pushes the image using a short-lived role, so there are no stored AWS keys. |
| **Amazon CloudWatch** | Server logs and deployment visibility. |

Request path: *browser → Amplify (static client) → HTTPS/WSS via ALB → ECS Express Mode → Fargate Node.js server → shared engine.* Everything runs in `ap-south-2` (Hyderabad).

## Verification

I tested against the real AWS deployment, not only locally.

- **Protocol level (19 checks passed):** origin restrictions, private room create and join, third-player rejection, correct role assignment, about 90 synchronised turns including 22 Guard Leaps, a check that hidden information never reaches the wrong player, round transitions and role swap, match completion, mutual rematch, and disconnect with token reconnect.
- **Browser level (11 checks passed, independent browser contexts):** room creation and join through the UI, ready system and host start, role-specific screens, refresh and reconnect into the same match, invalid room-code feedback, third-player rejection, and no console errors.
- **Automated suites:** 164 tests pass (92 engine, 38 bots, 34 server). CI runs typecheck, tests and a smoke test on every push.

## Honest limitations

- **State is in memory.** Restarting the server ends active matches. The service therefore runs a single task and should only be redeployed when no matches are active. This was a deliberate first-release trade-off to keep the authoritative design simple and correct.
- **Not yet tested:** long soak runs, large-scale concurrency, and behaviour while a deployment overlaps.
- **Balance numbers are for v3.1.0**, before the Guard Leap existed. See `docs/balance/latest.md`. Leap has been verified for correctness (22 Leaps in the production run) but not re-simulated for balance.

**Next step:** move room state into Amazon ElastiCache (Redis) so the server can run several tasks, survive restarts and deploy without dropping matches.

## AI tools used

ChatGPT and Devin helped with coding.

## Credits

All art is drawn in code and all sound is synthesised in the browser. Inter and Fraunces fonts load from Google Fonts at runtime (SIL OFL). See `client/public/assets/CREDITS.md`.