> **SUPERSEDED — pre-rework bot sweep.** This report was generated before the belief-state bot rework and reflects an earlier baseline (70.6% Guard / 29.4% Thief, 10 flagged). Use [`latest.md`](latest.md) as the current authoritative balance report (53.3% Guard / 46.7% Thief, 9 flagged).

# Lantern Heist Balance Report

- **Verdict:** **FAIL**
- **Config:** v3.1.0+custom overrides={"earlyPingTurn":8}
- **Seed:** `sim-v31`
- **Bots:** `camper, rusher, responder, decoyBluffer, scout`
- **Tuning:** `{"steadyPick":true}`
- **Matches / Rounds:** 7500 matches, 15144 rounds (59.2s)

## Summary & Pass Bars

| Metric                              | Value                   | Target        |
| ----------------------------------- | ----------------------- | ------------- |
| Overall Guard / Thief win %         | 70.6% / 29.4%           | 40–60% (FAIL) |
| Worst pairing check                 | 10 flagged              | 25–75% (FAIL) |
| 1-1 Sudden-death rate               | 1.9% (144/7500 matches) | < 20% (PASS)  |
| Average round length                | 13.8 turns              | max 30        |
| Timeout share                       | 2.9%                    | info          |
| M9 obstacle-free fallback rate      | 0.00% (0/15144 rounds)  | < 5% (PASS)   |
| Catch within 3t of 1st alarm        | 42.5% of caught rounds  | info          |
| Mean decoys used / Thief round      | 0.16                    | cap 2         |
| Mean Thief lanterns / round         | 0.20                    | cap 3         |
| Mean Guard lanterns / round         | 0.35                    | cap 5         |
| Guard learned nothing before turn 8 | 69.8%                   | info          |
| avgTurnFirstInfo (opp/alarm/ping)   | 7.73 turns              | info          |
| close vs non-close Guard win %      | 85.3% / 68.0%           | check skew    |

## Focus Summary (Hunter Guard & Key Matchups)

| Guard     | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | FirstInfo t | Bar  |
| --------- | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ---- |
| camper    | decoyBluffer | 602    | 30.7    | 69.3    | 14.4      | 1.0       | 8.19        | PASS |
| responder | camper       | 607    | 90.6    | 9.4     | 10.6      | 0.2       | 8.02        | FLAG |
| responder | rusher       | 610    | 83.4    | 16.6    | 10.5      | 0.0       | 8.01        | FLAG |
| responder | responder    | 618    | 86.4    | 13.6    | 10.6      | 0.0       | 7.90        | FLAG |
| responder | decoyBluffer | 604    | 88.6    | 11.4    | 11.4      | 0.2       | 7.61        | FLAG |
| responder | scout        | 605    | 92.4    | 7.6     | 10.1      | 0.0       | 5.02        | FLAG |

## Guard vs Thief Win-Rate Matrix

> `!` flags any pairing outside the 25–75% spec bar.

| Guard \ Thief | camper              | rusher              | responder           | decoyBluffer        | scout               |
| ------------- | ------------------- | ------------------- | ------------------- | ------------------- | ------------------- |
| camper        | G 73.8% / T 26.2%   | G 62.8% / T 37.2%   | G 66.8% / T 33.2%   | G 30.7% / T 69.3%   | G 78.9% / T 21.1% ! |
| rusher        | G 77.0% / T 23.0% ! | G 71.5% / T 28.5%   | G 69.5% / T 30.5%   | G 44.5% / T 55.5%   | G 70.8% / T 29.2%   |
| responder     | G 90.6% / T 9.4% !  | G 83.4% / T 16.6% ! | G 86.4% / T 13.6% ! | G 88.6% / T 11.4% ! | G 92.4% / T 7.6% !  |
| decoyBluffer  | G 81.0% / T 19.0% ! | G 71.9% / T 28.1%   | G 75.2% / T 24.8% ! | G 30.1% / T 69.9%   | G 87.7% / T 12.3% ! |
| scout         | G 72.6% / T 27.4%   | G 71.3% / T 28.7%   | G 70.1% / T 29.9%   | G 47.3% / T 52.7%   | G 71.4% / T 28.6%   |

## Per-Pairing Details

| Guard        | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | Catch<=3t % | Decoys | Lantern T/G | Blind<Ping % | FirstInfo t | Bar  |
| ------------ | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ------ | ----------- | ------------ | ----------- | ---- |
| camper       | camper       | 602    | 73.8    | 26.2    | 13.2      | 0.0       | 61.3        | 0.00   | 0.00/0.06   | 95.5         | 8.70        | PASS |
| camper       | rusher       | 605    | 62.8    | 37.2    | 14.2      | 2.8       | 57.9        | 0.00   | 0.00/0.07   | 97.9         | 8.56        | PASS |
| camper       | responder    | 602    | 66.8    | 33.2    | 14.0      | 4.0       | 61.9        | 0.00   | 0.00/0.06   | 97.7         | 8.55        | PASS |
| camper       | decoyBluffer | 602    | 30.7    | 69.3    | 14.4      | 1.0       | 11.7        | 0.83   | 0.00/0.05   | 71.9         | 8.19        | PASS |
| camper       | scout        | 602    | 78.9    | 21.1    | 15.2      | 3.7       | 44.6        | 0.00   | 0.99/0.07   | 1.7          | 5.06        | FLAG |
| rusher       | camper       | 605    | 77.0    | 23.0    | 12.9      | 0.0       | 59.2        | 0.00   | 0.00/0.00   | 96.5         | 8.77        | FLAG |
| rusher       | rusher       | 607    | 71.5    | 28.5    | 15.3      | 3.6       | 39.1        | 0.00   | 0.00/0.00   | 99.0         | 8.63        | PASS |
| rusher       | responder    | 607    | 69.5    | 30.5    | 15.1      | 4.6       | 42.1        | 0.00   | 0.00/0.00   | 99.5         | 8.64        | PASS |
| rusher       | decoyBluffer | 607    | 44.5    | 55.5    | 14.4      | 0.3       | 3.7         | 0.87   | 0.00/0.00   | 72.0         | 8.19        | PASS |
| rusher       | scout        | 606    | 70.8    | 29.2    | 15.8      | 4.6       | 32.9        | 0.00   | 0.99/0.00   | 0.0          | 5.01        | PASS |
| responder    | camper       | 607    | 90.6    | 9.4     | 10.6      | 0.2       | 33.7        | 0.00   | 0.00/1.94   | 70.3         | 8.02        | FLAG |
| responder    | rusher       | 610    | 83.4    | 16.6    | 10.5      | 0.0       | 39.9        | 0.00   | 0.00/1.74   | 76.9         | 8.01        | FLAG |
| responder    | responder    | 618    | 86.4    | 13.6    | 10.6      | 0.0       | 38.2        | 0.00   | 0.00/1.75   | 72.0         | 7.90        | FLAG |
| responder    | decoyBluffer | 604    | 88.6    | 11.4    | 11.4      | 0.2       | 22.7        | 0.63   | 0.00/2.08   | 55.5         | 7.61        | FLAG |
| responder    | scout        | 605    | 92.4    | 7.6     | 10.1      | 0.0       | 29.3        | 0.00   | 0.98/0.91   | 0.0          | 5.02        | FLAG |
| decoyBluffer | camper       | 604    | 81.0    | 19.0    | 13.0      | 0.0       | 68.5        | 0.00   | 0.00/0.00   | 96.5         | 8.72        | FLAG |
| decoyBluffer | rusher       | 604    | 71.9    | 28.1    | 14.4      | 6.3       | 63.4        | 0.00   | 0.00/0.00   | 98.7         | 8.58        | PASS |
| decoyBluffer | responder    | 601    | 75.2    | 24.8    | 14.7      | 9.0       | 64.8        | 0.00   | 0.00/0.00   | 99.3         | 8.57        | FLAG |
| decoyBluffer | decoyBluffer | 618    | 30.1    | 69.9    | 14.2      | 0.2       | 12.4        | 0.82   | 0.00/0.00   | 73.8         | 8.21        | PASS |
| decoyBluffer | scout        | 603    | 87.7    | 12.3    | 16.6      | 14.8      | 61.6        | 0.00   | 1.00/0.00   | 1.2          | 5.05        | FLAG |
| scout        | camper       | 605    | 72.6    | 27.4    | 12.9      | 0.0       | 52.2        | 0.00   | 0.00/0.00   | 96.2         | 8.74        | PASS |
| scout        | rusher       | 606    | 71.3    | 28.7    | 15.3      | 4.6       | 39.4        | 0.00   | 0.00/0.00   | 99.5         | 8.60        | PASS |
| scout        | responder    | 605    | 70.1    | 29.9    | 15.4      | 4.6       | 35.6        | 0.00   | 0.00/0.00   | 99.3         | 8.61        | PASS |
| scout        | decoyBluffer | 601    | 47.3    | 52.7    | 14.0      | 0.7       | 3.9         | 0.83   | 0.00/0.00   | 73.9         | 8.20        | PASS |
| scout        | scout        | 608    | 71.4    | 28.6    | 16.1      | 6.6       | 32.2        | 0.00   | 1.00/0.00   | 0.3          | 5.02        | PASS |

## Win Rate by Layout Preset

`close` skews Guard (85.3% Guard win rate with `lanternGuard = 6`).

| Layout   | Rounds | Guard % | Thief % | Avg Turns | Timeout % | M9 Fallback % | Note                              |
| -------- | ------ | ------- | ------- | --------- | --------- | ------------- | --------------------------------- |
| triangle | 3423   | 66.0    | 34.0    | 13.6      | 1.3       | 0.00          | Skew >10pp                        |
| wings    | 2689   | 69.1    | 30.9    | 13.8      | 3.9       | 0.00          | Skew >10pp                        |
| pinwheel | 3224   | 69.6    | 30.4    | 13.7      | 1.7       | 0.00          | Skew >10pp                        |
| spread   | 3488   | 67.5    | 32.5    | 13.4      | 1.2       | 0.00          | Skew >10pp                        |
| close    | 2320   | 85.3    | 14.7    | 14.6      | 8.1       | 0.00          | Guard skew (check lanternGuard=6) |
