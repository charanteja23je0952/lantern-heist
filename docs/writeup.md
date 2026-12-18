# Lantern Heist — Project Writeup

## Overview

Lantern Heist is a two-player, simultaneous-turn stealth tactics game played on a 15×15 grid. One side is the Thief, who must reach and open a chest while avoiding capture. The other side is the Guard, who uses limited information, alarms and movement to locate the Thief. Fog of war is central to the design: each player receives a sanitised view rather than the complete game state.

## Gameplay loop

Each turn, both players choose one action and lock it in. The engine resolves the actions together and produces a new player-specific view. The Thief can move, pick a nearby chest, raise a lantern or place a decoy. The Guard can move, raise a lantern or wait. The Thief wins a round by completing the required consecutive chest-pick actions; the Guard wins by catching the Thief or surviving until the turn limit.

## Architecture

The repository separates the authoritative rules engine, bot strategies, server, and browser client. `engine/` owns map generation, legal action resolution, match progression and view sanitisation. `bots/` contains strategies that receive only a `View`; its `createLocalSession()` adapter runs a human-versus-bot match in the browser. `server/` owns the online transport/session boundary. `client/` is a TypeScript/Vite interface that draws the board, retains explored terrain locally, collects one action per turn and displays post-round results. Shared contracts are defined in `engine/src/types.ts`; the client does not edit game rules or access authoritative `GameState`.

## Information security and fog of war

Only the current player's `View` is used for live rendering and input. The client does not infer the opponent's hidden location or action. Previously visible terrain is cached locally and drawn dimly, while current visible tiles are brighter. Chest pins remain public, and alarm indicators intentionally do not distinguish real alarms from decoys in the Guard's live view. Replay data is displayed only after a round has finished, when the local session exposes it.

## Client experience

The browser client offers a role and bot selection screen, a short rules guide, a 15×15 interactive board, action controls, an eight-second decision countdown, a reveal pause, and round/match result screens. The local client submits Wait when the decision timer expires. The board supports pointer and touch selection and respects the user's reduced-motion preference.

## Current scope and limitations

The implemented playable path is local human-versus-bot mode. Online matchmaking and WebSocket room joining remain separate integration work against the server contract. The UI does not claim that online play is available. Visual assets are currently drawn procedurally on canvas; no third-party art or audio assets are bundled.

## Demo checklist

- Start a local match as either role and select a bot strategy.
- Select a reachable tile and lock in a move.
- Use the Thief's Pick/Decoy controls and either role's Lantern/Wait controls where legal.
- Allow the turn clock to expire to observe the automatic Wait action.
- Complete a round and inspect its turn-record replay, then continue or start a new match.
