# Lantern Heist

Two-player, simultaneous-turn, winter fog-of-war stealth game (Thief vs. Guard) on a 15×15 grid.

## Repository layout & ownership

| Folder / file | Owner | Notes |
| --- | --- | --- |
| `engine/` | **A** | Shared pure TS (no DOM, no Node-only APIs in `src/`). B reads only. |
| `bots/` | **A** | Bots read `View` from `viewFor()` only (never `GameState`). |
| `tools/` | **A** | Bot-vs-bot balance runner (`sim.ts`); outputs CSV/JSON to `docs/balance/`. |
| `server/` | **A** | WebSocket server, rooms, timers, rejoin, AFK. |
| `infra/` | **A** | Dockerfile, deploy scripts, AWS (`wss://`) setup. |
| `client/` | **B** | Vite + TS browser client. |
| `fixtures/` | **B** | Hand-written `View` JSON fixtures matching `engine/src/types.ts`. |
| `client/public/assets/` | **B** | CC0 or licensed art/audio with `CREDITS.md`. |
| `docs/writeup.md` | **B** draft, **A** review | Project writeup and demo video links. |
| `docs/balance/` | **A** | Charts and balance results for the video. |
| `README.md` | Shared | A writes run & deploy; B writes play & UI. |
| Root `package.json`, `tsconfig.base.json` | **A** first | B edits only to add client deps. |

## Quick start

Requirements: Node.js `>= 20` and npm.

```bash
npm install
npm run typecheck
npm test
npm run build
```

`package-lock.json` is committed so GitHub Actions `npm ci` works. Run every script from the repo root.

### Workspace commands

- `npm run build:engine` — compile `@lantern-heist/engine` to `engine/dist/`
- `npm run dev:client` — start client dev server (once B adds Vite config & script in `client/`)
- `npm run dev:server` — start WebSocket server (once A adds dev script in `server/`)
- `npm run sim` — run bot-vs-bot balance simulation (once A implements `tools/sim.ts`)

## Day 1 first-push checklist

1. **A pushes to `main`:** root workspace files, `.gitignore`, folder skeleton, `engine/src/config.ts`, `engine/src/types.ts`, and `package-lock.json`.
2. **A drops the rules spec** (export of Rules Spec v3.1) into `docs/` as `Lantern_Heist_Rules_Spec_v3_1.md`. `engine/src/config.ts` and `engine/src/types.ts` already follow v3.1; read `docs/contract.md` before changing either.
3. **B pushes right after to `main`:** `fixtures/*.json` matching `engine/src/types.ts` (see `fixtures/README.md`) and the Vite `client/` skeleton rendering one fixture. Once A's `viewFor` works, A replaces them with generated fixtures.
4. Once both are on `main`, **do not change `engine/src/config.ts` or `engine/src/types.ts` without coordinating first.**

## Git workflow

- Branches: `a/engine-mapgen`, `b/client-fog`, etc. Short PRs; avoid leaving work unmerged > ~3 hours.
- Commit prefixes: `engine:`, `bots:`, `server:`, `client:`, `infra:`, `docs:`.
- Tags: `v0-vs-bot` (end of Day 1), `submit` (final submission build).
- Day 2 hand-off: `createLocalSession()` is exported from `@lantern-heist/bots` (not the engine) matching the `CreateLocalSession` signature in `engine/src/types.ts`, for B's `client/src/net/localSession.ts`. Method names are frozen: `getView`, `submitAction`, `getReplay`, `getMatchState`, `nextRound`, `restart`.

## Play & UI

<!-- Owner: B -->

### Play locally against a bot

1. Install dependencies with `npm install` (Node.js 20 or newer).
2. Start the browser client with `npm run dev:client` and open the local URL printed by Vite.
3. Choose Thief or Guard, select a bot strategy, and start a match. The local browser mode uses `createLocalSession()` from `@lantern-heist/bots`; no server or network connection is required.
4. Tap a highlighted destination to plan a move, or choose Pick, Lantern, Decoy, or Wait. Press **Lock In** to commit. Actions resolve simultaneously against the bot.

### Controls and objectives

- **Thief:** reach a chest and pick its lock for four consecutive turns. Decoys can create misleading alarms; lanterns briefly expand vision.
- **Guard:** interpret alarms and catch the Thief by ending a turn on their tile or an adjacent tile.
- Each turn has an eight-second decision window. If it expires, the client submits Wait. A 1.5-second reveal pause follows each resolved turn.
- Previously explored terrain remains dimly visible; current vision is brighter. Chest pins are always shown. Hidden opponent actions and paths are never displayed.
- After a round, the client displays the result and the locally available turn-record replay. Continue to the next match round when available.

### Accessibility and presentation

The board is rendered on a 15×15 canvas and supports pointer/touch tile selection. Action controls are regular HTML buttons with visible selected/disabled states; status updates use a polite live region. The interface responds to `prefers-reduced-motion` and avoids relying on colour alone for alarm symbols (ringing `!`, empty `0`). The board is designed to remain usable on narrow mobile screens as well as desktop.

### Scope

The current browser implementation is local vs-bot play. The WebSocket message contract is documented in `docs/contract.md`; online room joining is not presented as a working client feature yet.

## Run & Deploy

<!-- Owner: A -->
_TBD — local server run command, Docker build, AWS deployment notes._
