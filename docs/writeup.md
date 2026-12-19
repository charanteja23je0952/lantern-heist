# Lantern Heist — Project Writeup

## Overview

Lantern Heist is a two-player, simultaneous-turn stealth tactics game played on a 15×15 grid. One side is the Thief, who must reach and open a chest while avoiding capture. The other side is the Guard, who uses limited information, alarms and movement to locate the Thief. Fog of war is central to the design: each player receives a sanitised view rather than the complete game state.

## Gameplay loop

Each turn, both players choose one action and lock it in. The engine resolves the actions together and produces a new player-specific view. The Thief can move, pick a nearby chest, raise a lantern or place a decoy. The Guard can move, raise a lantern or wait. The Thief wins a round by completing the required consecutive chest-pick actions; the Guard wins by catching the Thief or surviving until the turn limit.

## Architecture

The repository separates the authoritative rules engine, bot strategies, and browser client. `engine/` owns map generation, legal action resolution, match progression and view sanitisation. `bots/` contains strategies that receive only a `View`; its `createLocalSession()` adapter runs a human-versus-bot match directly in the browser with no backend required. Online rooms were not shipped: `server/` remains an unimplemented stub kept only so the workspace build stays intact, and no server is deployed. `client/` is a TypeScript/Vite interface that draws the board, retains explored terrain locally, collects one action per turn and displays post-round results. Shared contracts are defined in `engine/src/types.ts`; the client does not edit game rules or access authoritative `GameState`.

## Information security and fog of war

Only the current player's `View` is used for live rendering and input. The client does not infer the opponent's hidden location or action. Previously visible terrain is cached locally and drawn dimly, while current visible tiles are brighter. Chest pins remain public, and alarm indicators intentionally do not distinguish real alarms from decoys in the Guard's live view. Replay data is displayed only after a round has finished, when the local session exposes it.

## Client experience

The browser client offers a role and bot selection screen, a short rules guide, a 15×15 interactive board, action controls, untimed turns (since play is vs-bot only), a reveal pause, and round/match result screens. The board supports pointer and touch selection and respects the user's reduced-motion preference.

## Current scope and limitations

Per the project spec fallback, this submission ships **play-vs-bot only** as a static browser app bundled with `createLocalSession()` from `@lantern-heist/bots`. Online rooms, matchmaking, and WebSocket transport were not shipped; the online message format in `docs/contract.md` is kept as design-only documentation and `server/` is an unimplemented stub. The UI does not claim that online play is available. Visual assets are currently drawn procedurally on canvas; no third-party art or audio assets are bundled.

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
- Show untimed turn selection vs bot and the 1.5-second reveal pause after locking in.
- Complete a round and inspect its turn-record replay, then continue or start a new match.
- Show the balance chart (`docs/balance/balance-chart.svg` / `latest.md`) and briefly explain the 53.3% / 46.7% overall pass vs the 9 bot-skill-asymmetry flags.
