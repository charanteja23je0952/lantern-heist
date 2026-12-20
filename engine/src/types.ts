/**
 * Core shared data contracts for Lantern Heist (Rules Spec v3.1).
 *
 * Pure TS module: no DOM or Node-only APIs.
 * Coordinate with both owners (A & B) before changing any exported type.
 *
 * Hidden-information rule (spec V1 to V5): only `View` crosses to a client or a bot.
 * `GameState`, `AlarmState`, `TurnRecord` and `ReplayPayload` are server/engine-side.
 * Real and fake alarms must be indistinguishable inside a `View` (AL8).
 */

export type Role = 'thief' | 'guard';
export type PlayerId = 'p1' | 'p2';
export type TileType = 'open' | 'rock' | 'tree' | 'chest';
export type ChestId = 'A' | 'B' | 'C';
export type Direction = 'north' | 'east' | 'south' | 'west';
/** 3 by 3 sectors of 5 by 5 tiles, row-major: 0 = top-left, 8 = bottom-right (S8). */
export type Sector = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** (x, y) from 0 to 14, origin top-left. */
export interface Coord {
  readonly x: number;
  readonly y: number;
}

// ---------------------------------------------------------------------------
// Actions: exactly one per player per turn (spec section 5)
// ---------------------------------------------------------------------------

/**
 * Thief: a path of exactly 1 step. Guard: a path of 1..guardSpeed walking
 * steps, or exactly guardLeapDistance steps in one straight orthogonal
 * direction for a Leap (only while Leap is ready). Each step goes to an open
 * tile next to the previous one (A2). The path excludes the start tile.
 */
export interface MoveAction {
  readonly type: 'move';
  readonly path: readonly Coord[];
}

/** Thief only. Valid only when the Thief starts the turn next to that chest (A3). */
export interface PickAction {
  readonly type: 'pick';
  readonly chest: ChestId;
}

/** Radius LANTERN_THIEF / LANTERN_GUARD this turn; your tile glows for the opponent. You do not move (A5). */
export interface LanternAction {
  readonly type: 'lantern';
}

/** Thief only. Triggers an alarm at a chest where the Thief has no pick progress (A6). */
export interface DecoyAction {
  readonly type: 'decoy';
  readonly chest: ChestId;
}

export interface WaitAction {
  readonly type: 'wait';
}

export type Action = MoveAction | PickAction | LanternAction | DecoyAction | WaitAction;

// ---------------------------------------------------------------------------
// Authoritative state (engine / server only, never sent to a client or a bot)
// ---------------------------------------------------------------------------

export interface ChestState {
  readonly id: ChestId;
  readonly pos: Coord;
  /** Open tiles next to the chest where the Thief can stand to pick. */
  readonly pickSquares: readonly Coord[];
}

export type AlarmStatus = 'ringing' | 'empty';

/** One state per chest (AL1). `real` is server-only: it must never appear in a Guard view (AL8). */
export interface AlarmState {
  readonly chest: ChestId;
  readonly status: AlarmStatus;
  readonly turnsLeft: number;
  readonly real: boolean;
}

/** A decoy whose alarm starts ringing after DECOY_DELAY turns (AL2). */
export interface PendingDecoy {
  readonly chest: ChestId;
  readonly startsAfterTurn: number;
}

/** One counter with a chest id (A3). */
export interface PickProgress {
  readonly chest: ChestId;
  readonly progress: number;
}

export interface PlayerState {
  readonly id: PlayerId;
  readonly role: Role;
  readonly pos: Coord;
  readonly lanternsLeft: number;
  /** Always 0 for the Guard. */
  readonly decoysLeft: number;
  readonly connected: boolean;
  /** Consecutive timeouts (T7, T8). */
  readonly timeoutStreak: number;
}

export interface FootprintState {
  readonly pos: Coord;
  readonly expiresAfterTurn: number;
}

export type RoundPhase = 'active' | 'finished';
export type RoundOutcome = 'chest_opened' | 'caught' | 'timeout' | 'forfeit';

export interface RoundResult {
  /** 1 and 2 are the match rounds; 3 is sudden death (R6). */
  readonly roundNumber: number;
  readonly thiefId: PlayerId;
  readonly guardId: PlayerId;
  readonly outcome: RoundOutcome;
  readonly winnerId: PlayerId;
  /** Turn number the round ended on. A timeout, or a catch on the last turn, counts as maxTurns (R4). */
  readonly turns: number;
  /** Thief's best consecutive pick progress, 0 to pickTurns - 1 (R5 tiebreak). */
  readonly thiefBestPickProgress: number;
  readonly chestOpened: ChestId | null;
  readonly seed: string;
  readonly configVersion: string;
}

/** One resolved turn, for the replay (V4). Server-side only until the round ends. */
export interface TurnRecord {
  readonly turn: number;
  readonly thiefAction: Action;
  readonly guardAction: Action;
  readonly thiefFrom: Coord;
  readonly thiefTo: Coord;
  readonly guardFrom: Coord;
  readonly guardTo: Coord;
  readonly thiefGlow: boolean;
  readonly guardGlow: boolean;
  /** Every trigger this turn, marked real or fake (never shown to the Guard before the round ends). */
  readonly alarmTriggers: readonly { readonly chest: ChestId; readonly real: boolean }[];
  readonly pickProgressAfter: number;
  readonly outcome: RoundOutcome | null;
}

/**
 * Full authoritative state held by the engine / server.
 * MUST NEVER be sent directly to clients or passed to bots.
 */
export interface GameState {
  readonly configVersion: string;
  readonly seed: string;
  /** Which hand-made layout preset the map came from (M3). */
  readonly mapId: string;
  readonly roundNumber: number;
  readonly turn: number;
  readonly maxTurns: number;
  readonly phase: RoundPhase;
  /** Row-major grid: tiles[y][x]. */
  readonly tiles: readonly (readonly TileType[])[];
  readonly chests: readonly ChestState[];
  readonly players: {
    readonly thief: PlayerState;
    readonly guard: PlayerState;
  };
  readonly pick: PickProgress | null;
  /** Only chests with an active (ringing or empty) alarm appear here. */
  readonly alarms: readonly AlarmState[];
  readonly pendingDecoys: readonly PendingDecoy[];
  readonly footprints: readonly FootprintState[];
  readonly earlyPingSent: boolean;
  /** Guard Leap availability for the current turn. True at the start of every round. */
  readonly guardLeapReady: boolean;
  readonly history: readonly TurnRecord[];
  readonly result: RoundResult | null;
}

// ---------------------------------------------------------------------------
// Per-player sanitised views (output of viewFor(); the ONLY data a client or bot sees)
// ---------------------------------------------------------------------------

export interface VisibleTile {
  readonly pos: Coord;
  readonly type: TileType;
}

/** Chest pins are always known to both players (S4). */
export interface ChestPin {
  readonly id: ChestId;
  readonly pos: Coord;
}

export interface VisibleOpponent {
  readonly pos: Coord;
  readonly revealedBy: 'vision' | 'lantern';
  /** Guard only: whether Leap is ready this turn. Present only on the Thief's view while the Guard is visible. */
  readonly leapReady?: boolean;
}

/** Identical for real and fake alarms (AL8). No flag, no id, no trigger turn. */
export interface VisibleAlarm {
  readonly chest: ChestId;
  readonly status: AlarmStatus;
  readonly turnsLeft: number;
}

/**
 * What happened in the last resolution, limited to what this player may know.
 * It never reveals the opponent's action, path or resources.
 */
export type VisibleEvent =
  | { readonly kind: 'self_action'; readonly action: Action }
  /** The opponent raised a lantern: their exact tile is shown for this turn only (S3). */
  | { readonly kind: 'opponent_glow'; readonly pos: Coord }
  /** A trigger at this chest, real or fake. Also covers a refresh of an already-ringing alarm (AL3). */
  | { readonly kind: 'alarm_trigger'; readonly chest: ChestId }
  /** The Guard's proximity cleared this alarm (AL6). */
  | { readonly kind: 'alarm_empty'; readonly chest: ChestId };

export interface ViewSelf {
  readonly id: PlayerId;
  readonly pos: Coord;
  readonly lanternsLeft: number;
  /** Set by the session layer once the player pressed Lock In. The opponent's lock is never shown (T2). */
  readonly lockedIn?: boolean;
}

export interface ViewBase {
  readonly configVersion: string;
  readonly roundNumber: number;
  readonly turn: number;
  readonly maxTurns: number;
  readonly phase: RoundPhase;
  /** Absolute deadline of the current turn, in server time (T1). Added by the session layer. */
  readonly deadlineMs?: number;
  readonly self: ViewSelf;
  /** Tiles currently in vision (S1). The client builds dim terrain memory from earlier views (S5). */
  readonly visibleTiles: readonly VisibleTile[];
  readonly chests: readonly ChestPin[];
  /** Only under S2: the opponent is in vision, or raised a lantern this turn. */
  readonly opponent: VisibleOpponent | null;
  readonly opponentConnected: boolean;
  readonly alarms: readonly VisibleAlarm[];
  readonly events: readonly VisibleEvent[];
  /** End tiles this player may legally move to this turn (for tap-to-move highlights). */
  readonly reachable: readonly Coord[];
  /** Set once the round has ended. */
  readonly result: RoundResult | null;
}

/** Thief-only information. The Guard's view type has no such field, so it cannot leak by accident (V3). */
export interface ThiefOnly {
  readonly decoysLeft: number;
  readonly pickChest: ChestId | null;
  readonly pickProgress: number;
  /** Private labels for the Thief's own alarms (AL9). */
  readonly alarmLabels: readonly { readonly chest: ChestId; readonly label: 'real' | 'decoy' }[];
  /** One faint pulse along the larger axis gap, no distance (S7). */
  readonly footstep: Direction | null;
  /** The Guard got an early ping on this turn: show the 'you were heard' icon (S8). */
  readonly heard: boolean;
}

export interface VisibleFootprint {
  readonly pos: Coord;
  /** Turns since the Thief left this tile. */
  readonly age: number;
}

export interface GuardOnly {
  /** Sector holding the Thief, set only on the ping turn (S8). */
  readonly earlyPing: Sector | null;
  /** Empty unless FOOTPRINTS_ON (S6). */
  readonly footprints: readonly VisibleFootprint[];
  /** Whether the Guard can Leap this turn (false during the one-turn recovery). */
  readonly leapReady: boolean;
  /** Legal Leap landing tiles this turn (empty while recovering or when finished). */
  readonly leapReachable: readonly Coord[];
}

export interface ThiefView extends ViewBase {
  readonly role: 'thief';
  readonly thief: ThiefOnly;
}

export interface GuardView extends ViewBase {
  readonly role: 'guard';
  readonly guard: GuardOnly;
}

/** The ONLY state object allowed across the wire to clients and into bots. Narrow on `role`. */
export type View = ThiefView | GuardView;

// ---------------------------------------------------------------------------
// Post-round reveal replay (V4, optional)
// ---------------------------------------------------------------------------

export interface ReplayPayload {
  readonly configVersion: string;
  readonly seed: string;
  readonly mapId: string;
  readonly roundNumber: number;
  readonly thiefId: PlayerId;
  readonly guardId: PlayerId;
  readonly tiles: readonly (readonly TileType[])[];
  readonly chests: readonly ChestState[];
  readonly turns: readonly TurnRecord[];
  readonly result: RoundResult;
}

// ---------------------------------------------------------------------------
// Match state (R1 to R7)
// ---------------------------------------------------------------------------

export type MatchStatus = 'in_progress' | 'sudden_death' | 'finished';

export type MatchDecidedBy =
  | 'round_wins'
  | 'faster_result' // R4
  | 'pick_progress' // R5
  | 'sudden_death' // R6
  | 'forfeit'; // R7

export interface MatchState {
  readonly matchId: string;
  readonly seed: string;
  /** Seeded coin flip at room start (R2). */
  readonly firstThiefId: PlayerId;
  readonly status: MatchStatus;
  readonly currentRound: number;
  readonly rounds: readonly RoundResult[];
  /** There are no draws, so this is only null while the match is undecided. */
  readonly winnerId: PlayerId | null;
  readonly decidedBy: MatchDecidedBy | null;
}

// ---------------------------------------------------------------------------
// Wire messages (WebSocket mode)
// ---------------------------------------------------------------------------

/** Sent only when the player presses Lock In. The choice before that stays on the client (T2). */
export interface LockMessage {
  readonly type: 'lock';
  /** Late or duplicate turns are ignored (T1). */
  readonly turn: number;
  readonly action: Action;
}

export type RoomErrorCode =
  | 'invalid_request'
  | 'invalid_room_code'
  | 'room_not_found'
  | 'room_expired'
  | 'room_closed'
  | 'room_full'
  | 'invalid_reconnect_token'
  | 'already_joined'
  | 'room_code_unavailable'
  | 'rate_limited'
  | 'not_host'
  | 'room_not_ready'
  | 'match_already_started'
  | 'action_rejected';

export type RoomPhase =
  | 'waiting_for_opponent'
  | 'waiting_for_players'
  | 'ready_to_start'
  | 'starting'
  | 'ready'
  | 'paused'
  | 'closed';

export interface RoomPlayerStatus {
  readonly playerId: PlayerId;
  readonly isHost: boolean;
  readonly connected: boolean;
  readonly ready: boolean;
}

export type ClientMessage =
  | { readonly type: 'create_room' }
  | { readonly type: 'join'; readonly room: string; readonly sessionToken?: string }
  | { readonly type: 'set_ready'; readonly ready: boolean }
  | { readonly type: 'start_match' }
  | LockMessage
  | { readonly type: 'next_round' }
  | { readonly type: 'rematch' }
  | { readonly type: 'leave' };

export type ServerMessage =
  | {
      readonly type: 'room_created';
      readonly room: string;
      readonly playerId: PlayerId;
      readonly isHost: true;
      readonly sessionToken: string;
    }
  | {
      readonly type: 'room_joined';
      readonly room: string;
      readonly playerId: PlayerId;
      readonly isHost: false;
      readonly sessionToken: string;
    }
  | {
      readonly type: 'room_reconnected';
      readonly room: string;
      readonly playerId: PlayerId;
      readonly isHost: boolean;
      readonly sessionToken: string;
    }
  | {
      readonly type: 'room_status';
      readonly room: string;
      readonly status: RoomPhase;
      readonly hostPlayerId: PlayerId;
      readonly players: readonly RoomPlayerStatus[];
      readonly turnDeadlineMs?: number;
      readonly graceRemainingMs?: number;
      /** Seats that voted to advance past the finished round. Empty unless a round end is awaiting votes. */
      readonly nextRoundVotes: readonly PlayerId[];
      /** Seats that voted to play another match. Only meaningful once the match is finished. */
      readonly rematchVotes: readonly PlayerId[];
    }
  | { readonly type: 'view'; readonly view: View }
  | { readonly type: 'match'; readonly match: MatchState }
  | { readonly type: 'replay'; readonly replay: ReplayPayload }
  | { readonly type: 'error'; readonly code: RoomErrorCode; readonly message: string };

// ---------------------------------------------------------------------------
// Vs-bot browser mode contract (client/src/net/localSession.ts)
// ---------------------------------------------------------------------------

export interface LocalSessionOptions {
  readonly humanRole: Role;
  readonly botId: string;
  readonly seed?: string;
}

export interface LocalSession {
  getView(): View;
  /** Counts as Lock In. Resolves the turn with the bot's action and returns the new view (with `events`). */
  submitAction(action: Action): View;
  /** Available once the round has ended. Only the local mode has it for now (V4). */
  getReplay(): ReplayPayload | null;
  getMatchState(): MatchState;
  /** Starts the next round of the match, including a sudden-death round when needed. */
  nextRound(): View;
  restart(seed?: string): View;
}

export type CreateLocalSession = (options: LocalSessionOptions) => LocalSession;
