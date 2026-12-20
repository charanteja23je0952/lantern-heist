# Contract between engine (A) and client (B)

Source of truth: `engine/src/types.ts` and `engine/src/config.ts`, built from Rules Spec v3.2.
Do not change either file without telling the other person first.

## The one rule
Only a `View` crosses to the client or a bot. Never `GameState`, `AlarmState`, `TurnRecord` or `ReplayPayload` before the round ends.

## What B receives
- `View` is `ThiefView | GuardView`. Narrow on `view.role`. Thief-only data lives in `view.thief`, Guard-only data in `view.guard`.
- `visibleTiles` are the tiles in vision right now. B builds the dim terrain memory from earlier views (S5).
- `chests` are plain pins (always known). They carry no pick progress.
- `alarms` are `{chest, status, turnsLeft}`. Real and fake alarms look identical. The Thief's private labels are in `view.thief.alarmLabels`.
- `events` list what the player may know happened last turn: their own action, the opponent's lantern glow, an alarm trigger or refresh (flash the banner), an alarm cleared. Use them for the reveal pause. They never include the opponent's action or path.
- `reachable` are the tiles the player can WALK to this turn, for tap-to-move highlights (both roles: 1 step). Guard Leap landings are separate, in `view.guard.leapReachable` (Guard view only, empty while recovering).
- `view.guard.leapReady` / `view.guard.leapReachable`: the Guard's Leap status and landing tiles (cyan diamonds on the board).
- `opponent` is set only when the opponent is in vision or raised a lantern this turn. For the Thief it may carry `leapReady` — the Guard's Leap status — and only while the Guard is visible.
- Draw the whole 15 by 15 board. The Thief lantern radius is 7, so a smaller camera would clip it.

## Actions (one per turn)
`move` (a path of 1 step for both roles; for the Guard a straight 2-step path is a Leap — only valid while `view.guard.leapReady`), `pick` (Thief, needs a chest next to you), `lantern`, `decoy` (Thief, names a chest), `wait`.
A lantern turn does not move you. A decoy is only an alarm trigger, so there are no decoy objects on the map.

## Sessions
- **Vs-bot (shipped on `main`):** `CreateLocalSession` (`submitAction` counts as Lock In and returns the next `View`; `getReplay()` works after the round ends).
- **Online WebSocket (in progress on branch `a/online-rooms`):** Source of truth is `ClientMessage`, `ServerMessage`, and `RoomPhase` in `engine/src/types.ts`.

### Online WebSocket protocol (`a/online-rooms`)

Client → Server (`ClientMessage`):
- `{ type: 'join', room, sessionToken? }` — joins `room` (normalized uppercase room code). Creates the room if absent; rejects a 3rd distinct player with `error`. Rejoins the existing seat when `sessionToken` matches.
- `{ type: 'lock', turn, action }` — sent only when the player presses Lock In. Stale or duplicate `turn` messages are ignored.
- `{ type: 'next_round' }` — requests advancing to the next round once `phase === 'finished'` and the match is not finished. Both players must vote; the round starts when the second vote arrives. Rejected or stale requests get an `error` reply.
- `{ type: 'rematch' }` — requests another match once the current match is `finished`. Both players must vote; the server starts a fresh match in the same room when the second vote arrives. Rejected or stale requests get an `error` reply.
- `{ type: 'leave' }` — cleanly leaves the room.

Server → Client (`ServerMessage`):
- `{ type: 'joined', room, playerId, sessionToken }` — confirms seat assignment and issues the private reconnect token.
- `{ type: 'room_status', room, status, turnDeadlineMs?, graceRemainingMs?, nextRoundVotes, rematchVotes }` — `status` is `'waiting_for_opponent' | 'waiting_for_players' | 'ready_to_start' | 'starting' | 'ready' | 'paused' | 'closed'`. `nextRoundVotes` lists the seats that voted to advance past a finished round; `rematchVotes` lists the seats that voted for a new match (meaningful once `status` is `'closed'`). A `'closed'` room still accepts reconnects from its existing seats via `sessionToken`, but rejects new joins. Never exposes whether the opponent has locked in.
- `{ type: 'view', view }` — sanitised player-specific `View` from `viewFor(state, role)` only.
- `{ type: 'match', match }` — updated `MatchState` when a round/match changes.
- `{ type: 'replay', replay }` — sent only after `phase === 'finished'`.
- `{ type: 'error', message }` — validation, capacity, or state error.

Security rule remains unchanged: `GameState`, `AlarmState`, `TurnRecord`, and `ReplayPayload` never cross the wire before the round ends.

Disconnect & AFK (T5, T7, T8): if a socket drops during an active round the turn clock pauses and the room reports `paused` with `graceRemainingMs`. Reconnecting with the same `sessionToken` cancels the grace and resumes the clock with its remaining time. Grace is capped at `graceSeconds` per disconnect and `graceTotalSeconds` per round; expiry (or `afkLimit` consecutive turn timeouts) ends the round as a `forfeit` — the match closes immediately per R7 and both clients receive `match` + `replay`. Locks sent while `paused` still count toward the current turn. The same grace/pause applies if a turn resolves while a player is disconnected: the paused remainder is discarded and the next turn gets a fresh clock.

### Security notes

- `match` messages carry `MatchState` with `seed` blanked (`publicMatch`): the seed regenerates the full map, including fog-of-war-hidden tiles, so it never crosses the wire. `matchId` uses a per-room counter (`room-<CODE>-match-<n>`), not the seed.
- Room create/join attempts are limited per connection (10) and per client IP (30/minute). Reconnect tokens are per-seat secrets sent only to their owner; a replaced socket is closed and can no longer act.
- **Deployment requirement:** set `ALLOWED_ORIGINS` (comma-separated client origins, e.g. the deployed client URL) when running with `NODE_ENV=production`. With no allowlist the server accepts any origin in development but rejects all WebSocket upgrades in production.

## Open questions for the contract session
1. Do you need anything else in `events` for animation? (Add it now, not later.)
2. Is `lockedIn` on `self` enough for the Lock In button state?
3. Which constants does the client read from `DEFAULT_CONFIG`? (Suggested: gridSize, turnSeconds, revealMs, visionBase, lantern radii, pickTurns.)

## Finalized client-engine contract

### 1. Events
Keep the existing four `VisibleEvent` variants:
- `self_action`
- `opponent_glow`
- `alarm_trigger`
- `alarm_empty`

No additional events are required for the initial client implementation.

Events describe only information visible to the receiving player.
They must never expose hidden opponent actions, paths or resources.

### 2. lockedIn
`ViewSelf.lockedIn` is sufficient for the Lock In button.

- `true`: the local player has submitted their action.
- `false` or `undefined`: no action has been locked in.

The opponent's lock status must never be exposed.

### 3. Client-accessible constants
The client can import `DEFAULT_CONFIG` directly from `@lantern-heist/engine`.

The initial UI should use:

- `gridSize`
- `centre`
- `maxTurns`
- `turnSeconds`
- `revealMs`
- `catchRadius`
- `visionBase`
- `lanternThief`
- `lanternGuard`
- `thiefLanterns`
- `guardLanterns`
- `decoys`
- `emptyRadius`
- `footstepRadius`
- `earlyPingTurn`
- `thiefSpeed`
- `guardSpeed`
- `guardLeapDistance`
- `guardLeapCooldownTurns`
- `pickTurns`

The engine remains the source of truth for all gameplay rules.
The client must not independently implement gameplay calculations.

### Public API
The engine exposes:

- `createRound(options)`
- `resolveTurn(state, thiefAction, guardAction)`
- `viewFor(state, role)`
- `createMatch(options)`

`createLocalSession(options)` is exported from **`@lantern-heist/bots`**, not the
engine: it needs both packages and the engine cannot import bots. Its six method
names are frozen: `getView`, `submitAction`, `getReplay`, `getMatchState`,
`nextRound`, `restart`.

Only `View` objects may be sent to the client or bots.
`GameState` remains engine/server-side.
