> **SUPERSEDED — pre-rework bot sweep.** This report was generated before the belief-state bot rework and reflects an earlier baseline (68.3% Guard / 31.7% Thief, 12 flagged). Use [`latest.md`](latest.md) as the current authoritative balance report (53.3% Guard / 46.7% Thief, 9 flagged).

# Lantern Heist Balance Report

- **Verdict:** **FAIL**
- **Config:** v3.1.0
- **Seed:** `sim-v31`
- **Bots:** `camper, rusher, responder, decoyBluffer, scout`
- **Tuning:** `{"steadyPick":true}`
- **Matches / Rounds:** 7500 matches, 15165 rounds (36.1s)

## Summary & Pass Bars

| Metric                              | Value                   | Target        |
| ----------------------------------- | ----------------------- | ------------- |
| Overall Guard / Thief win %         | 68.3% / 31.7%           | 40–60% (FAIL) |
| Worst pairing check                 | 12 flagged              | 25–75% (FAIL) |
| 1-1 Sudden-death rate               | 2.2% (165/7500 matches) | < 20% (PASS)  |
| Average round length                | 13.4 turns              | max 30        |
| Timeout share                       | 3.7%                    | info          |
| M9 obstacle-free fallback rate      | 0.00% (0/15165 rounds)  | < 5% (PASS)   |
| Catch within 3t of 1st alarm        | 43.2% of caught rounds  | info          |
| Mean decoys used / Thief round      | 0.18                    | cap 2         |
| Mean Thief lanterns / round         | 0.20                    | cap 3         |
| Mean Guard lanterns / round         | 0.34                    | cap 5         |
| Guard learned nothing before turn 5 | 100.0%                  | info          |
| avgTurnFirstInfo (opp/alarm/ping)   | 5.80 turns              | info          |
| close vs non-close Guard win %      | 83.8% / 65.5%           | check skew    |

## Focus Summary (Hunter Guard & Key Matchups)

| Guard     | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | FirstInfo t | Bar  |
| --------- | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ---- |
| camper    | decoyBluffer | 606    | 18.0    | 82.0    | 13.5      | 0.3       | 6.00        | FLAG |
| responder | camper       | 606    | 91.1    | 8.9     | 10.7      | 0.2       | 6.00        | FLAG |
| responder | rusher       | 611    | 83.5    | 16.5    | 10.4      | 0.0       | 6.00        | FLAG |
| responder | responder    | 611    | 86.6    | 13.4    | 10.4      | 0.0       | 6.00        | FLAG |
| responder | decoyBluffer | 604    | 90.2    | 9.8     | 11.3      | 0.2       | 5.99        | FLAG |
| responder | scout        | 603    | 92.4    | 7.6     | 10.0      | 0.0       | 5.02        | FLAG |

## Guard vs Thief Win-Rate Matrix

> `!` flags any pairing outside the 25–75% spec bar.

| Guard \ Thief | camper              | rusher              | responder           | decoyBluffer        | scout               |
| ------------- | ------------------- | ------------------- | ------------------- | ------------------- | ------------------- |
| camper        | G 73.8% / T 26.2%   | G 62.9% / T 37.1%   | G 66.8% / T 33.2%   | G 18.0% / T 82.0% ! | G 78.7% / T 21.3% ! |
| rusher        | G 76.7% / T 23.3% ! | G 68.2% / T 31.8%   | G 66.5% / T 33.5%   | G 41.1% / T 58.9%   | G 64.7% / T 35.3%   |
| responder     | G 91.1% / T 8.9% !  | G 83.5% / T 16.5% ! | G 86.6% / T 13.4% ! | G 90.2% / T 9.8% !  | G 92.4% / T 7.6% !  |
| decoyBluffer  | G 81.0% / T 19.0% ! | G 71.7% / T 28.3%   | G 75.2% / T 24.8% ! | G 20.6% / T 79.4% ! | G 87.8% / T 12.2% ! |
| scout         | G 73.1% / T 26.9%   | G 65.8% / T 34.2%   | G 64.9% / T 35.1%   | G 39.6% / T 60.4%   | G 69.5% / T 30.5%   |

## Per-Pairing Details

| Guard        | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | Catch<=3t % | Decoys | Lantern T/G | Blind<Ping % | FirstInfo t | Bar  |
| ------------ | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ------ | ----------- | ------------ | ----------- | ---- |
| camper       | camper       | 602    | 73.8    | 26.2    | 13.2      | 0.0       | 61.3        | 0.00   | 0.00/0.06   | 100.0        | 6.00        | PASS |
| camper       | rusher       | 603    | 62.9    | 37.1    | 14.2      | 2.8       | 58.0        | 0.00   | 0.00/0.07   | 99.8         | 5.99        | PASS |
| camper       | responder    | 603    | 66.8    | 33.2    | 14.0      | 4.0       | 61.7        | 0.00   | 0.00/0.06   | 99.7         | 5.99        | PASS |
| camper       | decoyBluffer | 606    | 18.0    | 82.0    | 13.5      | 0.3       | 0.9         | 0.94   | 0.00/0.04   | 100.0        | 6.00        | FLAG |
| camper       | scout        | 601    | 78.7    | 21.3    | 15.2      | 3.7       | 44.6        | 0.00   | 0.99/0.07   | 99.8         | 5.03        | FLAG |
| rusher       | camper       | 604    | 76.7    | 23.3    | 12.8      | 0.0       | 58.3        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| rusher       | rusher       | 613    | 68.2    | 31.8    | 14.0      | 6.9       | 39.4        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| rusher       | responder    | 606    | 66.5    | 33.5    | 14.3      | 9.2       | 37.5        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| rusher       | decoyBluffer | 610    | 41.1    | 58.9    | 13.6      | 0.5       | 2.0         | 0.92   | 0.00/0.00   | 100.0        | 5.99        | PASS |
| rusher       | scout        | 604    | 64.7    | 35.3    | 14.9      | 7.5       | 37.6        | 0.00   | 0.99/0.00   | 100.0        | 5.01        | PASS |
| responder    | camper       | 606    | 91.1    | 8.9     | 10.7      | 0.2       | 37.4        | 0.00   | 0.00/1.92   | 100.0        | 6.00        | FLAG |
| responder    | rusher       | 611    | 83.5    | 16.5    | 10.4      | 0.0       | 41.8        | 0.00   | 0.00/1.62   | 100.0        | 6.00        | FLAG |
| responder    | responder    | 611    | 86.6    | 13.4    | 10.4      | 0.0       | 40.6        | 0.00   | 0.00/1.63   | 100.0        | 6.00        | FLAG |
| responder    | decoyBluffer | 604    | 90.2    | 9.8     | 11.3      | 0.2       | 23.2        | 0.68   | 0.00/2.06   | 100.0        | 5.99        | FLAG |
| responder    | scout        | 603    | 92.4    | 7.6     | 10.0      | 0.0       | 25.0        | 0.00   | 0.98/0.90   | 100.0        | 5.02        | FLAG |
| decoyBluffer | camper       | 605    | 81.0    | 19.0    | 13.0      | 0.0       | 68.4        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| decoyBluffer | rusher       | 607    | 71.7    | 28.3    | 14.3      | 6.3       | 63.5        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| decoyBluffer | responder    | 600    | 75.2    | 24.8    | 14.7      | 9.0       | 65.0        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| decoyBluffer | decoyBluffer | 627    | 20.6    | 79.4    | 13.3      | 0.0       | 0.0         | 0.92   | 0.00/0.00   | 100.0        | 6.00        | FLAG |
| decoyBluffer | scout        | 606    | 87.8    | 12.2    | 16.6      | 14.7      | 62.1        | 0.00   | 1.00/0.00   | 100.0        | 5.02        | FLAG |
| scout        | camper       | 605    | 73.1    | 26.9    | 12.9      | 0.0       | 50.0        | 0.00   | 0.00/0.00   | 100.0        | 5.99        | PASS |
| scout        | rusher       | 608    | 65.8    | 34.2    | 14.3      | 8.9       | 38.2        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| scout        | responder    | 610    | 64.9    | 35.1    | 14.1      | 7.7       | 36.4        | 0.00   | 0.00/0.00   | 100.0        | 6.00        | PASS |
| scout        | decoyBluffer | 603    | 39.6    | 60.4    | 13.5      | 0.7       | 2.1         | 0.92   | 0.00/0.00   | 100.0        | 5.99        | PASS |
| scout        | scout        | 607    | 69.5    | 30.5    | 15.2      | 9.7       | 36.1        | 0.00   | 0.99/0.00   | 100.0        | 5.01        | PASS |

## Win Rate by Layout Preset

`close` skews Guard (83.8% Guard win rate with `lanternGuard = 6`).

| Layout   | Rounds | Guard % | Thief % | Avg Turns | Timeout % | M9 Fallback % | Note                              |
| -------- | ------ | ------- | ------- | --------- | --------- | ------------- | --------------------------------- |
| triangle | 3426   | 61.8    | 38.2    | 12.7      | 1.2       | 0.00          | Skew >10pp                        |
| wings    | 2702   | 71.2    | 28.8    | 14.0      | 5.2       | 0.00          | Skew >10pp                        |
| pinwheel | 3229   | 67.3    | 32.7    | 13.1      | 1.7       | 0.00          | Skew >10pp                        |
| spread   | 3487   | 63.2    | 36.8    | 12.6      | 1.0       | 0.00          | Skew >10pp                        |
| close    | 2321   | 83.8    | 16.2    | 15.3      | 12.4      | 0.00          | Guard skew (check lanternGuard=6) |
