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
_TBD — controls, how to play, accessibility notes._

## Run & Deploy

<!-- Owner: A -->
_TBD — local server run command, Docker build, AWS deployment notes._
