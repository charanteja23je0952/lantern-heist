# Client UX Handoff (for Teammate B)

Actionable visual/UX checklist derived from the updated engine/bot contract. No `client/` changes are included in this repo pass.

## Bot Difficulty Mapping (existing IDs)

| UI Label | Bot ID | Profile |
| --- | --- | --- |
| **Rookie** | `camper` | Center-camping Guard, ignores `earlyPing`, ~`0.08` blunder rate (still takes guaranteed catches), `steadyPick: true` via `localSession`. |
| **Bluffer** | `decoyBluffer` | `BeliefState`-powered Thief: scores bluffs (`distToTarget - 0.5 * expectedDistGuardToBluff`), avoids bluffs inside `emptyRadius`, pivots on `alarm_empty`/`footstep`/`heard`, EV picking. |
| **Hunter** | `responder` | Full `BeliefState` Guard: `earlyPing` hub patrol, rejects provably-fake alarms, strategic lantern timing, exact catch-prob maximization (`support <= 6` or visible Thief). |

## Visual & Timing Checklist

- [ ] **Persist Turn-5 `earlyPing` sector wash (3–4 turns):** When `view.guard.earlyPing !== null`, tint that 5×5 sector (`sectorOf`) on the Guard board and fade it out gradually over the next 3–4 turns instead of clearing on turn 6.
- [ ] **Pulsing directional `footstep` arc + passive `footstepRadius = 4` ring:** For Thief, draw a subtle passive ring at Manhattan radius `DEFAULT_CONFIG.footstepRadius` (4) around `self.pos`. When `view.thief.footstep !== null`, pulse a directional arc on that side (`north`/`east`/`south`/`west`).
- [ ] **Fading last-seen ghost marker with expanded reach hint:** When `view.opponent !== null`, store `{ pos, turn }` locally. On subsequent hidden turns, render a fading ghost at `pos` with a subtle diamond/ring expanding by `thiefSpeed` (1) per turn for Guard or about 1.5 tiles/turn (`guardSpeed` walk plus alternating Leap) for Thief.
- [ ] **Dashed `emptyRadius = 2` ring around ringing alarms (Guard):** For each `alarm` with `status === 'ringing'`, draw a dashed Manhattan ring of radius `DEFAULT_CONFIG.emptyRadius` (2) around that chest so the Guard can read AL6 clearing/narrowing range at a glance.
- [ ] **Auto-open `getReplay()` on `timeout` endings:** When `view.result?.outcome === 'timeout'`, automatically open the post-round replay view using `session.getReplay()` so players see how close the chase was.
- [ ] **Client-only bot cadence delay (400–800 ms):** Add a 400–800 ms visual pause after the player locks in a move against a bot before revealing the resolved view. Keep this strictly in the UI layer — never delay `engine/` or `bots/`.

## Suggested `DEFAULT_CONFIG` Imports

See [contract.md](../contract.md) for the updated list: `gridSize`, `centre`, `maxTurns`, `turnSeconds`, `revealMs`, `catchRadius`, `visionBase`, `lanternThief`, `lanternGuard`, `thiefLanterns`, `guardLanterns`, `decoys`, `emptyRadius`, `footstepRadius`, `earlyPingTurn`, `thiefSpeed`, `guardSpeed`, `guardLeapDistance`, `guardLeapCooldownTurns`, and `pickTurns`.
