# Balance sims

Bot-vs-bot balance runs live here as timestamped `sim-<iso>.json` summaries with
optional `sim-<iso>.csv` per-round detail. Regenerate with `npm run sim` from the
repo root (see `tools/sim.ts --help`).

## Tuning baseline: steadyPick is ON

All balance tuning and `--set` sweeps must run with the thief `steadyPick`
tuning enabled — it is the sim default (`--steady-pick`; use
`--no-steady-pick` only to reproduce the old behaviour).

Why: the thief brains' ~10% random action was firing *during* pick chains. A
random wait/move on a pick turn breaks the consecutive-pick counter, so thieves
silently lost ~10 win-rate points to their own RNG (matrix average 34.7% thief
wins without it vs 44.6% with it, same seeds, 1,000 rounds/pairing — see
`sim-2026-12-19T05-32-58-671Z` vs `sim-2026-12-19T05-33-11-538Z`). A human never
randomly abandons a pick, so the steadyPick baseline is the fairer model of
intended play. Each JSON records `botTuning` so runs are never ambiguous.

## Process gate: human playtests before changes

Before changing any balance constant or bot behaviour, run **5–10 human
matches** (vs-bot local mode) and note what feels off. Bots ignore several
mechanics — footsteps, the early ping, and lantern timing barely move sim
numbers — so only human play can tune those. Safe bot-vs-bot levers:
`pickTurns`, `decoys`, `decoyDelay`, `emptyRadius`, and the map settings.
`guardSpeed`, `thiefSpeed`, `catchRadius`, `footstepRadius`, `earlyPingTurn`
and the lantern radii need human data or bot changes first (bots hard-code
`DEFAULT_CONFIG` for speeds/grid/catch radius and never read footsteps or the
early ping).

With ~1,000 rounds the win-rate margin is about ±3 points; treat the numbers
as a smoke alarm, not a verdict. Keep every result file — the tuning loop is
one constant at a time, rerun, keep the file.
