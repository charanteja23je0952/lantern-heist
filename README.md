# Lantern Heist

Two-player, simultaneous-turn, winter fog-of-war stealth game (Thief vs. Guard) on a 15×15 grid.

## Repository layout & ownership

| Folder / file | Owner | Notes |
| --- | --- | --- |
| `engine/` | **A** | Shared pure TS (no DOM, no Node-only APIs in `src/`). B reads only. |
| `bots/` | **A** | Bots read `View` from `viewFor()` only (never `GameState`). |
| `tools/` | **A** | Bot-vs-bot balance runner (`sim.ts`); outputs CSV/JSON to `docs/balance/`. |
| `server/` | **A** | Unimplemented stub (online rooms were not shipped; vs-bot only). |
| `infra/` | **A** | Deployment notes (AWS Amplify config lives in root `amplify.yml`). |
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
- `npm run dev:server` — runs the unimplemented `server/` stub (prints a not-implemented note)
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
- There is no turn timer in local vs-bot mode (take as long as you need before pressing **Lock In**). A 1.5-second reveal pause follows each resolved turn.
- Previously explored terrain remains dimly visible; current vision is brighter. Chest pins are always shown. Hidden opponent actions and paths are never displayed.
- After a round, the client displays the result and the locally available turn-record replay. Continue to the next match round when available.

### Accessibility and presentation

The board is rendered on a 15×15 canvas and supports pointer/touch tile selection. Action controls are regular HTML buttons with visible selected/disabled states; status updates use a polite live region. The interface responds to `prefers-reduced-motion` and avoids relying on colour alone for alarm symbols (ringing `!`, empty `0`). The board is designed to remain usable on narrow mobile screens as well as desktop.

### Scope

The current browser implementation is local vs-bot play. The WebSocket message contract is documented in `docs/contract.md`; online room joining is not presented as a working client feature yet.

## Run & Deploy

<!-- Owner: A -->

**Live URL (AWS Amplify Hosting):** _TBD — replace with deployed `https://...amplifyapp.com` URL after deploying._

**Scope note:** This submission ships **play-vs-bot only**. `npm run build` compiles the pure TypeScript `engine/` and `bots/` packages and bundles `createLocalSession()` from `@lantern-heist/bots` directly into `client/dist/` (with relative `base: './'` paths in `client/vite.config.ts`). No backend server or WebSocket connection is required.

### Local commands (Node.js `>= 20`)

Run from the repository root:

```bash
npm install          # install all workspaces
npm run dev:client   # build engine and start Vite dev server (local play vs bot)
npm run build        # compile engine, bots, server stub, and static client/dist/
npm run sim          # run bot-vs-bot balance sim (writes docs/balance/sim-*.json/csv)
npm run smoke        # run 200-match smoke test against @lantern-heist/engine & bots
```

Additional checks: `npm run typecheck` and `npm test`. To preview the exact production bundle locally without a server, run `npm run preview --workspace=@lantern-heist/client`.

For `npm run sim` flags (e.g. `--rounds`, `--set`, `--steady-pick`), run `npm run sim -- --help`.

### Deploy static client on AWS Amplify Hosting

**Option 1 — Connect GitHub repo (uses [amplify.yml](amplify.yml)):**

1. Open the **AWS Amplify Console** and choose **Create new app** → **GitHub**.
2. Select this repository and branch (`main`).
3. Amplify auto-detects `amplify.yml` (`npm ci`, `npm run build`, artifact directory `client/dist`). Confirm the build image uses **Node.js 20+** (set via **App settings → Build settings** if needed).
4. Deploy, open the generated `https://...amplifyapp.com` URL, and play one quick round vs bot to verify the live site loads with zero server calls.

**Option 2 — Manual upload (no repo connection needed):**

1. Run `npm install` and `npm run build` locally.
2. Zip the **contents** of `client/dist/` (`index.html` and `assets/` at the root of the zip).
3. In **AWS Amplify Console**, choose **Create new app** → **Deploy without Git provider**, drag in the zip, and deploy.
4. Open the generated HTTPS URL, play one round to verify, and paste the live URL above.
