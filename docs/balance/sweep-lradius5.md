> **SUPERSEDED — pre-rework bot sweep.** This report was generated before the belief-state bot rework and reflects an earlier baseline (67.8% Guard / 32.2% Thief, 12 flagged). Use [`latest.md`](latest.md) as the current authoritative balance report (53.3% Guard / 46.7% Thief, 9 flagged).

# Lantern Heist Balance Report

- **Verdict:** **FAIL**
- **Config:** v3.1.0+custom overrides={"lanternGuard":5}
- **Seed:** `sim-v31`
- **Bots:** `camper, rusher, responder, decoyBluffer, scout`
- **Tuning:** `{"steadyPick":true}`
- **Matches / Rounds:** 7500 matches, 15170 rounds (53.6s)

## Summary & Pass Bars

| Metric                              | Value                   | Target        |
| ----------------------------------- | ----------------------- | ------------- |
| Overall Guard / Thief win %         | 67.8% / 32.2%           | 40–60% (FAIL) |
| Worst pairing check                 | 12 flagged              | 25–75% (FAIL) |
| 1-1 Sudden-death rate               | 2.3% (170/7500 matches) | < 20% (PASS)  |
| Average round length                | 13.5 turns              | max 30        |
| Timeout share                       | 3.7%                    | info          |
| M9 obstacle-free fallback rate      | 0.00% (0/15170 rounds)  | < 5% (PASS)   |
| Catch within 3t of 1st alarm        | 44.0% of caught rounds  | info          |
| Mean decoys used / Thief round      | 0.18                    | cap 2         |
| Mean Thief lanterns / round         | 0.20                    | cap 3         |
| Mean Guard lanterns / round         | 0.42                    | cap 5         |
| Guard learned nothing before turn 5 | 100.0%                  | info          |
| avgTurnFirstInfo (opp/alarm/ping)   | 5.80 turns              | info          |
| close vs non-close Guard win %      | 82.9% / 65.0%           | check skew    |

## Focus Summary (Hunter Guard & Key Matchups)

| Guard     | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | FirstInfo t | Bar  |
| --------- | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ---- |
| camper    | decoyBluffer | 606    | 17.8    | 82.2    | 13.5      | 0.3       | 6.00        | FLAG |
| responder | camper       | 607    | 89.6    | 10.4    | 11.2      | 0.2       | 6.00        | FLAG |
| responder | rusher       | 611    | 81.3    | 18.7    | 10.8      | 0.0       | 6.00        | FLAG |
| responder | responder    | 612    | 83.8    | 16.2    | 10.7      | 0.0       | 6.00        | FLAG |
| responder | decoyBluffer | 602    | 83.6    | 16.4    | 12.0      | 0.2       | 5.99        | FLAG |
| responder | scout        | 604    | 91.2    | 8.8     | 10.2      | 0.0       | 5.02        | FLAG |

## Guard vs Thief Win-Rate Matrix

> `!` flags any pairing outside the 25–75% spec bar.

| Guard \ Thief | camper              | rusher              | responder           | decoyBluffer        | scout               |
| ------------- | ------------------- | ------------------- | ------------------- | ------------------- | ------------------- |
| camper        | G 73.9% / T 26.1%   | G 62.7% / T 37.3%   | G 66.6% / T 33.4%   | G 17.8% / T 82.2% ! | G 78.9% / T 21.1% ! |
| rusher        | G 76.7% / T 23.3% ! | G 68.2% / T 31.8%   | G 66.5% / T 33.5%   | G 41.1% / T 58.9%   | G 64.7% / T 35.3%   |
| responder     | G 89.6% / T 10.4% ! | G 81.3% / T 18.7% ! | G 83.8% / T 16.2% ! | G 83.6% / T 16.4% ! | G 91.2% / T 8.8% !  |
| decoyBluffer  | G 81.0% / T 19.0% ! | G 71.7% / T 28.3%   | G 75.1% / T 24.9% ! | G 20.6% / T 79.4% ! | G 87.8% / T 12.2% ! |
| scout         | G 73.1% / T 26.9%   | G 65.8% / T 34.2%   | G 64.9% / T 35.1%   | G 39.6% / T 60.4%   | G 69.5% / T 30.5%   |

## Per-Pairing Details

| Guard        | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | Catch<=3t % | Decoys | Lantern T/G | Blind<Ping % | FirstInfo t | Bar  |
| ------------ | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ------ | ----------- | ------------ | ----------- | ---- |
| camper       | camper       | 602    | 73.9    | 26.1    | 13.2      | 0.0       | 61.3        | 0.00   | 0.00/0.06   | 100.0        | 6.00        | PASS |
| camper       | rusher       | 603    | 62.7    | 37.3    | 14.2      | 2.7       | 57.7        | 0.00   | 0.00/0.07   | 100.0        | 6.00        | PASS |
| camper       | responder    | 602    | 66.6    | 33.4    | 13.9      | 3.8       | 61.6        | 0.00   | 0.00/0.06   | 100.0        | 6.00        | PASS |
| camper       | decoyBluffer | 606    | 17.8    | 82.2    | 13.5      | 0.3       | 0.9         | 0.94   | 0.00/0.04   | 100.0        | 6.00        | FLAG |
| camper       | scout        | 601    | 78.9    | 21.1    | 15.2      | 3.7       | 44.7        | 0.00   | 0.99/0.07   | 99.8         | 5.03        | FLAG |
| rusher       | camper       | 604    | 76.7    | 23.3    | 12.8      | 0.0       | 58.3        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| rusher       | rusher       | 613    | 68.2    | 31.8    | 14.0      | 6.9       | 39.4        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| rusher       | responder    | 609    | 66.5    | 33.5    | 14.2      | 9.0       | 37.1        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| rusher       | decoyBluffer | 610    | 41.1    | 58.9    | 13.6      | 0.5       | 2.0         | 0.92   | 0.00/0.00   | 100.0        | 5.99        | PASS |
| rusher       | scout        | 604    | 64.7    | 35.3    | 14.9      | 7.5       | 37.6        | 0.00   | 0.99/0.00   | 100.0        | 5.01        | PASS |
| responder    | camper       | 607    | 89.6    | 10.4    | 11.2      | 0.2       | 42.0        | 0.00   | 0.00/2.48   | 100.0        | 6.00        | FLAG |
| responder    | rusher       | 611    | 81.3    | 18.7    | 10.8      | 0.0       | 46.9        | 0.00   | 0.00/2.12   | 100.0        | 6.00        | FLAG |
| responder    | responder    | 612    | 83.8    | 16.2    | 10.7      | 0.0       | 45.8        | 0.00   | 0.00/2.07   | 100.0        | 6.00        | FLAG |
| responder    | decoyBluffer | 602    | 83.6    | 16.4    | 12.0      | 0.2       | 20.9        | 0.71   | 0.00/2.64   | 100.0        | 5.99        | FLAG |
| responder    | scout        | 604    | 91.2    | 8.8     | 10.2      | 0.0       | 24.7        | 0.00   | 0.98/0.95   | 100.0        | 5.02        | FLAG |
| decoyBluffer | camper       | 605    | 81.0    | 19.0    | 13.0      | 0.0       | 68.4        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| decoyBluffer | rusher       | 607    | 71.7    | 28.3    | 14.3      | 6.3       | 63.5        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| decoyBluffer | responder    | 603    | 75.1    | 24.9    | 14.7      | 9.0       | 64.9        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| decoyBluffer | decoyBluffer | 627    | 20.6    | 79.4    | 13.3      | 0.0       | 0.0         | 0.92   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| decoyBluffer | scout        | 606    | 87.8    | 12.2    | 16.6      | 14.7      | 62.1        | 0.00   | 1.00/0.00   | 100.0        | 5.02        | FLAG |
| scout        | camper       | 605    | 73.1    | 26.9    | 12.9      | 0.0       | 50.0        | 0.00   | 0.00/0.00   | 100.0        | 5.99        | PASS |
| scout        | rusher       | 608    | 65.8    | 34.2    | 14.3      | 8.9       | 38.2        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| scout        | responder    | 609    | 64.9    | 35.1    | 14.0      | 7.6       | 36.4        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| scout        | decoyBluffer | 603    | 39.6    | 60.4    | 13.5      | 0.7       | 2.1         | 0.92   | 0.00/0.00   | 100.0        | 5.99        | PASS |
| scout        | scout        | 607    | 69.5    | 30.5    | 15.2      | 9.7       | 36.1        | 0.00   | 0.99/0.00   | 100.0        | 5.01        | PASS |

## Win Rate by Layout Preset

`close` skews Guard (82.9% Guard win rate with `lanternGuard = 5`).

| Layout   | Rounds | Guard % | Thief % | Avg Turns | Timeout % | M9 Fallback % | Note                              |
| -------- | ------ | ------- | ------- | --------- | --------- | ------------- | --------------------------------- |
| triangle | 3430   | 61.6    | 38.4    | 12.7      | 1.2       | 0.00          | Skew >10pp                        |
| wings    | 2701   | 69.9    | 30.1    | 14.1      | 5.1       | 0.00          | Skew >10pp                        |
| pinwheel | 3232   | 66.7    | 33.3    | 13.2      | 1.7       | 0.00          | Skew >10pp                        |
| spread   | 3485   | 63.0    | 37.0    | 12.6      | 0.9       | 0.00          | Skew >10pp                        |
| close    | 2322   | 82.9    | 17.1    | 15.4      | 12.3      | 0.00          | Guard skew (check lanternGuard=6) |
