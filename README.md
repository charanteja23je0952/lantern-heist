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
2. **A drops the rules spec** (export of Rules Spec v3.2) into `docs/` as `Lantern_Heist_Rules_Spec_v3_2.md`. `engine/src/config.ts` and `engine/src/types.ts` already follow v3.2; read `docs/contract.md` before changing either.
3. **B pushes right after to `main`:** `fixtures/*.json` matching `engine/src/types.ts` (see `fixtures/README.md`) and the Vite `client/` skeleton rendering one fixture. Once A's `viewFor` works, A replaces them with generated fixtures.
4. Once both are on `main`, **do not change `engine/src/config.ts` or `engine/src/types.ts` without coordinating first.**

## Git workflow

- Branches: `a/engine-mapgen`, `b/client-fog`, etc. Short PRs; avoid leaving work unmerged > ~3 hours.
- Commit prefixes: `engine:`, `bots:`, `server:`, `client:`, `infra:`, `docs:`.
- Tags: `v0-vs-bot` (end of Day 1), `submit` (final submission build).
- Day 2 hand-off: `createLocalSession()` is exported from `@lantern-heist/bots` (not the engine) matching the `CreateLocalSession` signature in `engine/src/types.ts`, for B's `client/src/net/localSession.ts`. Method names are frozen: `getView`, `submitAction`, `getReplay`, `getMatchState`, `nextRound`, `restart`.

## Play & UI

<!-- Owner: B -->

### Run the client

From the repository root (Node.js 20 or newer):

```bash
npm install
npm run dev:client   # builds the engine, then starts the Vite dev server; open the URL it prints
```

For a production bundle use `npm run build` (output in `client/dist/`) and `npm run preview --workspace=@lantern-heist/client`. Play is local vs-bot only: the client runs `createLocalSession()` from `@lantern-heist/bots` in the browser, so no server or network connection is needed.

### How a match works

1. On the home screen choose **Thief** or **Guard**, pick an opponent (or **Random**) and press **Start match**.
2. Each turn, choose one move or action, then **Lock in**. Both sides act at once; your opponent's choice is never shown.
3. A match is two rounds, and you swap roles between rounds. A tied match goes to sudden death. After each round you see the result and a replay with both paths and every alarm marked real or fake.

- **Thief:** stand next to a chest and pick its lock for 4 turns in a row. You can place 2 decoy alarms and use 3 lanterns per round.
- **Guard:** end a turn on or next to the Thief. Both roles walk 1 tile a turn; the Guard can also **Leap** 2 tiles in a straight line once every other turn (cyan diamond tiles), and has 5 lanterns. If 30 turns pass with no chest opened, the Guard wins.
- A lantern lets you see further, but your exact tile glows on your opponent's screen for that turn.
- Terrain you have seen stays drawn dimly; what you see right now is bright. Chests are always shown.

### Controls

| Input | Action |
| --- | --- |
| Tap / click a lit tile | Plan a move (Guard: tap a cyan Leap landing to Leap) |
| `W A S D` or arrow keys | Plan a move step by step (Guard: press the same direction twice to Leap) |
| `Q` | Lantern |
| `E` | Pick the lock (Thief, next to a chest) |
| `1` `2` `3` | Decoy alarm at chest A / B / C (Thief) |
| `Space` | Wait |
| `Enter` | Lock in |
| `Esc` or `Backspace` | Clear the current selection |
| `Esc` (help open) | Close the help overlay |

On touch screens the **Lock in** bar stays pinned to the bottom of the screen.

### Settings

Open **How to play** (the `?` button) to find the settings. They are stored in this browser only (`lh.settings`).

| Setting | Effect |
| --- | --- |
| Sound | Soft synthesised effects. Default on. (Also a speaker button in-game.) |
| 8-second turn timer | If time runs out you Wait; a move you had selected but not locked in does not count. Turn it off to see "No timer". Default on. The timer pauses while the help overlay is open. |
| Zoom camera | Follows you on a 9 × 9 window; chests outside it show as arrows at the edge. Default off. (Also a button in-game.) |
| Reduce motion | Turns off snow, fog and pulsing, and shows the replay fully drawn. Defaults to your system `prefers-reduced-motion`. |

### Demo mode

**Watch a demo match** on the home screen starts a match with a random bot and a random role. A bot plays your side, the turn timer is off and rounds advance on their own after the replay. Use **Stop demo** to leave.

### Opponents

Labels in the UI map to the bot ids in `bots/` (see `docs/balance/client_ux_handoff.md`):

| UI label | Bot id | Behaviour |
| --- | --- | --- |
| Rookie | `camper` | Holds the centre and waits for an alarm. Ignores the early ping and makes occasional blunders. |
| Sprinter | `rusher` | Beelines for the nearest chest. |
| Hunter | `responder` | Reads alarms, rejects provably fake ones and tracks you down. The default. |
| Trickster | `decoyBluffer` | Bluffs with decoys; not every alarm is real. |

The handoff note lists Rookie, Bluffer and Hunter. The client adds Sprinter and uses "Trickster" as the label for `decoyBluffer`.

### Accessibility and presentation

Action controls are real buttons with pressed and disabled states. The board is a canvas with a descriptive `aria-label` (role, position, number of reachable tiles). Status text and the intel log are polite live regions. The settings are `role="switch"` toggles, and the help overlay is a modal dialog that Esc closes. The game is fully playable from the keyboard. Alarms use a bell icon and text chips (Alarm, Real, Decoy, Quiet, Empty) as well as colour. Drawing is capped at about 30 frames per second, and the layout works on narrow phones and on desktop.

### Scope

The browser client is local vs-bot play only. `client/src/net/wsSession.ts` exists but is not wired into any screen, and online rooms are not offered. The message format in `docs/contract.md` is design-only.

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
