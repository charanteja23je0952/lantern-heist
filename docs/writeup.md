# Lantern Heist — Project Writeup

## Overview

Lantern Heist is a two-player, simultaneous-turn stealth tactics game played on a 15×15 grid. One side is the Thief, who must reach and open a chest while avoiding capture. The other side is the Guard, who uses limited information, alarms and movement to locate the Thief. Fog of war is central to the design: each player receives a sanitised view rather than the complete game state.

## Gameplay loop

Each turn, both players choose one action and lock it in. The engine resolves the actions together and produces a new player-specific view. The Thief can move, pick a nearby chest, raise a lantern, place a decoy or wait. The Guard can move, raise a lantern or wait. The Thief wins a round by completing the required consecutive chest-pick actions; the Guard wins by catching the Thief or surviving until the turn limit.

## Architecture

The repository separates the authoritative rules engine, bot strategies, and browser client. `engine/` owns map generation, legal action resolution, match progression and view sanitisation. `bots/` contains strategies that receive only a `View`; its `createLocalSession()` adapter runs a human-versus-bot match directly in the browser with no backend required. Online rooms were not shipped: `server/` remains an unimplemented stub kept only so the workspace build stays intact, and no server is deployed. `client/` is a TypeScript/Vite interface that draws the board, retains explored terrain locally, collects one action per turn and displays post-round results. Shared contracts are defined in `engine/src/types.ts`; the client does not edit game rules or access authoritative `GameState`.

## Information security and fog of war

Only the current player's `View` is used for live rendering and input. The client does not infer the opponent's hidden location or action. Previously visible terrain is cached locally and drawn dimly, while current visible tiles are brighter. Chest pins remain public, and alarm indicators intentionally do not distinguish real alarms from decoys in the Guard's live view. Replay data is displayed only after a round has finished, when the local session exposes it.

## Client

### Architecture

The client (`client/`) is a Vite + TypeScript single-page app with no UI framework.

- **Router (`main.ts`).** A small state machine moves between home, game, round result and match result, and owns the help overlay. Each screen is a `mount…(root, deps)` function that returns a cleanup function, so timers, listeners and animation loops are released on every switch.
- **Screens (`screens/`).** `home`, `game`, `roundResult`, `matchResult` and `howto` (help and settings). `game.ts` runs the turn loop in four phases: planning, resolving, reveal and done.
- **Board renderer (`render/board.ts`).** One canvas draws the grid, terrain, chests, alarms, sprites and effects from a plain data object passed to `draw()`. It never reads game state itself. `render/replay.ts` draws the post-round replay and `render/scene.ts` the home-screen scene. All art is code-drawn (`render/sprites.ts`).
- **`GameSession` abstraction (`net/session.ts`).** Screens talk to one interface (`getView`, `getMatch`, `getReplay`, `lock`, `nextRound`, `onUpdate`, `close`). `net/localSession.ts` implements it on top of `createLocalSession()` from `@lantern-heist/bots`. A WebSocket implementation (`wsSession.ts`) exists for the documented online contract but is not wired into any screen.
- **Client memory.** Everything the client remembers is folded from received `View`s in `absorb()`: explored terrain, the last-seen ghost, the early-ping sector, the player's own boot-print trail and the intel log. It is cleared when a new round starts. The client reads only from `View`; it does not compute gameplay rules (legal paths come from the engine's `pathForMove`/`isNextTo` helpers) and it never touches `GameState`. Game state is not stored in `localStorage`; only the settings key `lh.settings` is.

### Fog of war and last seen

Only terrain the player has seen is drawn. Tiles in the current `visibleTiles` are bright; previously seen rocks and trees are redrawn at half brightness from the client memory; everything else stays dark. Chest pins are public in the `View` and always shown. The edge of the current vision is drawn as the exact Manhattan diamond.

When `view.opponent` is non-null the client records `{pos, turn}`. While the opponent is hidden, a faded ghost sprite is drawn there with the label "T6 · Last seen" and a ring that grows each turn by the opponent's speed (Thief speed 1 for the Guard, Guard speed 2 for the Thief). Nothing is inferred about hidden positions or actions. Alarm labels (Real/Decoy) are shown to the Thief only because the Thief's `View` contains them; the Guard's view cannot tell them apart.

### UX features from `client_ux_handoff.md`

- **Early-ping sector wash:** the 5 × 5 sector from `guard.earlyPing` is tinted and fades out over 4 turns instead of disappearing on the next turn.
- **Footsteps (Thief):** a faint passive ring at radius `footstepRadius` (4) and a pulsing directional arc when `thief.footstep` is set.
- **Last-seen ghost** with a growing reach ring (above).
- **Dashed `emptyRadius` ring** (2) around each ringing alarm for the Guard.
- **Auto replay:** the round result screen shows the replay as soon as it opens and plays it through, including after a `timeout` ending.
- **Cadence delay:** after Lock in, the client pauses a random 400-800 ms before it asks the session to resolve the turn, then a reveal pause follows (`revealMs`, 1.5 s, when something notable happened, otherwise 0.5 s). This is client-only; `engine/` and `bots/` are untouched.

Beyond the checklist the client adds an 8-second turn timer (if time runs out the player Waits, and an unlocked selection does not count) that can be turned off, a pause of all deadlines while the help overlay is open, a 9 × 9 zoom camera with chest edge arrows, a boot-print trail and sprite tween for the player's own moves, an intel log, synthesised sound, a replay with both paths and revealed alarms, a share-card PNG for the match result, and a demo mode in which a bot plays the human side.

### Accessibility and performance

- Reduce motion (defaulting to the system preference) removes snow, fog and pulsing, skips sprite tweens and shows the replay fully drawn.
- The whole game works from the keyboard (WASD/arrows, Q, E, 1-3, Space, Enter, Esc). The help overlay is a modal dialog closed by Esc; settings are `role="switch"` toggles.
- The board canvas has an `aria-label`; alarm/status banners and the intel log are polite live regions; alarms are also shown as text chips, not colour alone.
- Board drawing is capped at about 30 fps (a minimum 30 ms gap between draws; about 31 fps measured) and skipped while the tab is hidden; snow is capped under 100 flakes; the canvas scales by at most 2x device pixel ratio.
- The Lock in bar is sticky on small screens, and the screen is kept awake during a game where the browser supports the Wake Lock API.

### Testing

Checked with scripted Playwright runs (headless Chromium, `page.clock` to control time, Vite dev server) plus `tsc --noEmit` and `vite build`:

- full matches played through to the match result screen;
- timer expiry locks Wait, and an unlocked choice does not count;
- the help overlay freezes the timer at its current value, and Esc closes it;
- "No timer" mode does not auto-lock;
- the 30 fps cap (about 31 frames per second measured);
- reduce motion removes snow and fog;
- zoom mode on a phone-sized viewport (9 × 9 window and chest edge arrows);
- boot-print trail, sprite tween and the early-ping wash fading from turn 6 to turn 10;
- Thief side: last-seen ghost with reach ring, footstep arc, Real/Decoy chips;
- Guard alarm screens on mobile and desktop, and the round and match result screens.

Not covered: there are no automated unit tests for the client (the QA scripts are manual harnesses, not part of `npm test`), and nothing was run on real phones, Safari or Firefox. Screenshots were compared by eye to the design references. The Fraunces and Inter fonts could not load in the offline test browser, so heading appearance was only seen with fallback fonts. Sound output, share-sheet sharing and the Wake Lock behaviour were not tested. Online play is not built.

## Current scope and limitations

Per the project spec fallback, this submission ships **play-vs-bot only** as a static browser app bundled with `createLocalSession()` from `@lantern-heist/bots`. Online rooms, matchmaking, and WebSocket transport were not shipped; the online message format in `docs/contract.md` is kept as design-only documentation and `server/` is an unimplemented stub. The UI does not claim that online play is available. All art is drawn in code and all sounds are synthesised in the browser; the only external dependency is the Inter and Fraunces fonts, requested from Google Fonts at runtime and not bundled (`client/public/assets/CREDITS.md`).

## Balance results (Config v3.1.0)

Automated simulation (`docs/balance/latest.md`, seed `sim-v31`, 12,500 matches / 25,405 rounds, `steadyPick: true`) reports:

- **Overall Guard / Thief win rate:** **53.3% / 46.7%** — **PASS** (40–60% target).
- **1–1 sudden-death rate:** **3.2%** (405/12,500) — **PASS** (< 20% target).
- **M9 obstacle-free fallback rate:** **0.00%** (0/25,405) — **PASS** (< 5% target).
- **Average round length:** **12.8 turns** (max 30); timeout share 1.8%.
- **Overall verdict: FAIL on the per-pairing bar (9 of 25 pairings flagged outside 25–75%).**

Why those pairings flag without indicating a broken core game:

1. **`decoyBluffer` Thief vs weaker Guard bots** (`camper` 80.4%, `rusher` 81.7%, `decoyBluffer` 79.0%, `scout` 80.7% Thief wins): those four Guard bots lack belief-state decoy rejection, so they chase fake alarms. Against the full belief-state Guard (`responder`), `decoyBluffer` drops to **24.6% Thief / 75.4% Guard** (just 0.4 pp outside the bar).
2. **Stronger Guard vs simpler Thief bots** (`responder` vs `camper` 82.5% Guard, `decoyBluffer` Guard vs `camper` 80.1% / `scout` 87.4% Guard, `camper` Guard vs `scout` 78.7% Guard): predictable or decoy-free Thieves struggle against patient Guards.
3. **Layout skew on `close`:** `close` maps favour the Guard at **62.9%** (vs 51.4–51.9% on `triangle`, `wings`, `pinwheel`, and `spread`), a minor follow-up candidate if future tuning touches map generation or `lanternGuard`.

Balance chart: [balance-chart.svg](balance/balance-chart.svg). Earlier `docs/balance/sweep-*.md` files predate the belief-state bot rework and are marked superseded.

## Human playtests

_TBD — add 5–10 local/deployed vs-bot playtest notes (role, bot, outcome, turn count, feel notes on footsteps, early ping, and decoys)._

## Deployment & demo

- **Live URL (AWS Amplify):** _TBD — paste deployed HTTPS URL_
- **Demo video:** _TBD — paste video link_

## Demo checklist

- Open the deployed AWS URL (or local build) and note that the submission is vs-bot only.
- Start a match as either role and select a bot strategy.
- Select a reachable tile and lock in a move.
- Use the Thief's Pick/Decoy controls and either role's Lantern/Wait controls where legal.
- Show the 8-second turn timer (and that it can be turned off in the help overlay), then the short pause after locking in.
- Complete a round and inspect its turn-record replay, then continue or start a new match.
- Show the balance chart (`docs/balance/balance-chart.svg` / `latest.md`) and briefly explain the 53.3% / 46.7% overall pass vs the 9 bot-skill-asymmetry flags.
