> **SUPERSEDED — pre-rework bot sweep.** This report was generated before the belief-state bot rework and reflects an earlier baseline (75.2% Guard / 24.8% Thief, 17 flagged). Use [`latest.md`](latest.md) as the current authoritative balance report (53.3% Guard / 46.7% Thief, 9 flagged).

# Lantern Heist Balance Report

- **Verdict:** **FAIL**
- **Config:** v3.1.0+custom overrides={"earlyPingTurn":0}
- **Seed:** `sim-v31`
- **Bots:** `camper, rusher, responder, decoyBluffer, scout`
- **Tuning:** `{"steadyPick":true}`
- **Matches / Rounds:** 7500 matches, 15169 rounds (54.0s)

## Summary & Pass Bars

| Metric                              | Value                   | Target        |
| ----------------------------------- | ----------------------- | ------------- |
| Overall Guard / Thief win %         | 75.2% / 24.8%           | 40–60% (FAIL) |
| Worst pairing check                 | 17 flagged              | 25–75% (FAIL) |
| 1-1 Sudden-death rate               | 2.3% (169/7500 matches) | < 20% (PASS)  |
| Average round length                | 14.6 turns              | max 30        |
| Timeout share                       | 7.0%                    | info          |
| M9 obstacle-free fallback rate      | 0.00% (0/15169 rounds)  | < 5% (PASS)   |
| Catch within 3t of 1st alarm        | 42.8% of caught rounds  | info          |
| Mean decoys used / Thief round      | 0.15                    | cap 2         |
| Mean Thief lanterns / round         | 0.20                    | cap 3         |
| Mean Guard lanterns / round         | 0.35                    | cap 5         |
| Guard learned nothing before turn 0 | 2.9%                    | info          |
| avgTurnFirstInfo (opp/alarm/ping)   | 8.96 turns              | info          |
| close vs non-close Guard win %      | 85.7% / 73.3%           | check skew    |

## Focus Summary (Hunter Guard & Key Matchups)

| Guard     | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | FirstInfo t | Bar  |
| --------- | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ---- |
| camper    | decoyBluffer | 601    | 36.6    | 63.4    | 14.9      | 0.7       | 10.76       | PASS |
| responder | camper       | 607    | 90.1    | 9.9     | 10.7      | 0.2       | 8.85        | FLAG |
| responder | rusher       | 608    | 82.6    | 17.4    | 10.6      | 0.0       | 8.24        | FLAG |
| responder | responder    | 618    | 86.2    | 13.8    | 10.6      | 0.0       | 8.13        | FLAG |
| responder | decoyBluffer | 603    | 81.3    | 18.7    | 11.1      | 0.0       | 8.29        | FLAG |
| responder | scout        | 606    | 93.9    | 6.1     | 10.1      | 0.0       | 5.02        | FLAG |

## Guard vs Thief Win-Rate Matrix

> `!` flags any pairing outside the 25–75% spec bar.

| Guard \ Thief | camper              | rusher              | responder           | decoyBluffer        | scout               |
| ------------- | ------------------- | ------------------- | ------------------- | ------------------- | ------------------- |
| camper        | G 73.8% / T 26.2%   | G 62.9% / T 37.1%   | G 66.8% / T 33.2%   | G 36.6% / T 63.4%   | G 78.7% / T 21.3% ! |
| rusher        | G 79.2% / T 20.8% ! | G 83.6% / T 16.4% ! | G 82.8% / T 17.2% ! | G 53.9% / T 46.1%   | G 85.5% / T 14.5% ! |
| responder     | G 90.1% / T 9.9% !  | G 82.6% / T 17.4% ! | G 86.2% / T 13.8% ! | G 81.3% / T 18.7% ! | G 93.9% / T 6.1% !  |
| decoyBluffer  | G 81.0% / T 19.0% ! | G 71.8% / T 28.2%   | G 75.2% / T 24.8% ! | G 39.5% / T 60.5%   | G 87.7% / T 12.3% ! |
| scout         | G 75.3% / T 24.7% ! | G 82.6% / T 17.4% ! | G 82.6% / T 17.4% ! | G 59.2% / T 40.8%   | G 87.2% / T 12.8% ! |

## Per-Pairing Details

| Guard        | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | Catch<=3t % | Decoys | Lantern T/G | Blind<Ping % | FirstInfo t | Bar  |
| ------------ | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ------ | ----------- | ------------ | ----------- | ---- |
| camper       | camper       | 602    | 73.8    | 26.2    | 13.2      | 0.0       | 61.3        | 0.00   | 0.00/0.06   | 1.2          | 11.92       | PASS |
| camper       | rusher       | 606    | 62.9    | 37.1    | 14.2      | 2.8       | 58.0        | 0.00   | 0.00/0.07   | 2.5          | 9.75        | PASS |
| camper       | responder    | 602    | 66.8    | 33.2    | 14.0      | 4.0       | 61.9        | 0.00   | 0.00/0.06   | 3.0          | 9.84        | PASS |
| camper       | decoyBluffer | 601    | 36.6    | 63.4    | 14.9      | 0.7       | 2.3         | 0.79   | 0.00/0.05   | 0.5          | 10.76       | PASS |
| camper       | scout        | 602    | 78.7    | 21.3    | 15.2      | 3.7       | 44.5        | 0.00   | 0.99/0.07   | 0.2          | 5.06        | FLAG |
| rusher       | camper       | 606    | 79.2    | 20.8    | 13.1      | 0.0       | 66.5        | 0.00   | 0.00/0.00   | 0.0          | 11.84       | FLAG |
| rusher       | rusher       | 611    | 83.6    | 16.4    | 18.8      | 21.6      | 39.6        | 0.00   | 0.00/0.00   | 12.6         | 9.57        | FLAG |
| rusher       | responder    | 605    | 82.8    | 17.2    | 18.5      | 24.5      | 45.0        | 0.00   | 0.00/0.00   | 15.0         | 9.47        | FLAG |
| rusher       | decoyBluffer | 608    | 53.9    | 46.1    | 14.5      | 1.0       | 1.6         | 0.77   | 0.00/0.00   | 0.0          | 10.41       | PASS |
| rusher       | scout        | 612    | 85.5    | 14.5    | 18.7      | 21.1      | 37.8        | 0.00   | 0.99/0.00   | 0.0          | 5.01        | FLAG |
| responder    | camper       | 607    | 90.1    | 9.9     | 10.7      | 0.2       | 33.7        | 0.00   | 0.00/1.97   | 0.2          | 8.85        | FLAG |
| responder    | rusher       | 608    | 82.6    | 17.4    | 10.6      | 0.0       | 39.0        | 0.00   | 0.00/1.77   | 0.0          | 8.24        | FLAG |
| responder    | responder    | 618    | 86.2    | 13.8    | 10.6      | 0.0       | 37.9        | 0.00   | 0.00/1.78   | 0.0          | 8.13        | FLAG |
| responder    | decoyBluffer | 603    | 81.3    | 18.7    | 11.1      | 0.0       | 19.4        | 0.60   | 0.00/2.03   | 0.0          | 8.29        | FLAG |
| responder    | scout        | 606    | 93.9    | 6.1     | 10.1      | 0.0       | 29.5        | 0.00   | 0.98/0.96   | 0.0          | 5.02        | FLAG |
| decoyBluffer | camper       | 606    | 81.0    | 19.0    | 13.0      | 0.0       | 68.4        | 0.00   | 0.00/0.00   | 0.0          | 11.87       | FLAG |
| decoyBluffer | rusher       | 603    | 71.8    | 28.2    | 14.4      | 6.3       | 63.3        | 0.00   | 0.00/0.00   | 6.0          | 9.25        | PASS |
| decoyBluffer | responder    | 601    | 75.2    | 24.8    | 14.7      | 9.0       | 64.8        | 0.00   | 0.00/0.00   | 8.7          | 9.13        | FLAG |
| decoyBluffer | decoyBluffer | 615    | 39.5    | 60.5    | 14.5      | 0.2       | 0.0         | 0.73   | 0.00/0.00   | 0.0          | 10.68       | PASS |
| decoyBluffer | scout        | 609    | 87.7    | 12.3    | 16.6      | 14.6      | 61.8        | 0.00   | 1.00/0.00   | 0.0          | 5.05        | FLAG |
| scout        | camper       | 608    | 75.3    | 24.7    | 13.3      | 0.0       | 62.7        | 0.00   | 0.00/0.00   | 0.0          | 12.07       | FLAG |
| scout        | rusher       | 609    | 82.6    | 17.4    | 18.0      | 20.7      | 42.2        | 0.00   | 0.00/0.00   | 11.5         | 9.40        | FLAG |
| scout        | responder    | 602    | 82.6    | 17.4    | 18.3      | 21.3      | 41.7        | 0.00   | 0.00/0.00   | 12.1         | 9.43        | FLAG |
| scout        | decoyBluffer | 603    | 59.2    | 40.8    | 14.5      | 1.2       | 1.7         | 0.76   | 0.00/0.00   | 0.0          | 10.38       | PASS |
| scout        | scout        | 616    | 87.2    | 12.8    | 18.8      | 21.8      | 38.5        | 0.00   | 1.00/0.00   | 0.0          | 5.03        | FLAG |

## Win Rate by Layout Preset

`close` skews Guard (85.7% Guard win rate with `lanternGuard = 6`).

| Layout   | Rounds | Guard % | Thief % | Avg Turns | Timeout % | M9 Fallback % | Note                              |
| -------- | ------ | ------- | ------- | --------- | --------- | ------------- | --------------------------------- |
| triangle | 3432   | 73.0    | 27.0    | 14.6      | 7.0       | 0.00          | Skew >10pp                        |
| wings    | 2691   | 70.6    | 29.4    | 14.5      | 6.7       | 0.00          | Skew >10pp                        |
| pinwheel | 3233   | 75.5    | 24.5    | 14.9      | 7.8       | 0.00          | Skew >10pp                        |
| spread   | 3498   | 73.7    | 26.3    | 14.5      | 7.3       | 0.00          | Skew >10pp                        |
| close    | 2315   | 85.7    | 14.3    | 14.3      | 5.8       | 0.00          | Guard skew (check lanternGuard=6) |
