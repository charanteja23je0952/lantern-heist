# Lantern Heist Balance Report

- **Verdict:** **FAIL**
- **Config:** v3.1.0
- **Seed:** `sim-v31`
- **Bots:** `camper, rusher, responder, decoyBluffer, scout`
- **Tuning:** `{"steadyPick":true}`
- **Matches / Rounds:** 12500 matches, 25405 rounds (51.8s)

## Summary & Pass Bars

| Metric                              | Value                    | Target        |
| ----------------------------------- | ------------------------ | ------------- |
| Overall Guard / Thief win %         | 53.3% / 46.7%            | 40–60% (PASS) |
| Worst pairing check                 | 9 flagged                | 25–75% (FAIL) |
| 1-1 Sudden-death rate               | 3.2% (405/12500 matches) | < 20% (PASS)  |
| Average round length                | 12.8 turns               | max 30        |
| Timeout share                       | 1.8%                     | info          |
| M9 obstacle-free fallback rate      | 0.00% (0/25405 rounds)   | < 5% (PASS)   |
| Catch within 3t of 1st alarm        | 39.3% of caught rounds   | info          |
| Mean decoys used / Thief round      | 0.17                     | cap 2         |
| Mean Thief lanterns / round         | 0.20                     | cap 3         |
| Mean Guard lanterns / round         | 0.32                     | cap 5         |
| Guard learned nothing before turn 5 | 99.9%                    | info          |

## Guard vs Thief Win-Rate Matrix

> `!` flags any pairing outside the 25–75% spec bar.

| Guard \ Thief | camper              | rusher            | responder         | decoyBluffer        | scout               |
| ------------- | ------------------- | ----------------- | ----------------- | ------------------- | ------------------- |
| camper        | G 73.0% / T 27.0%   | G 62.8% / T 37.2% | G 65.6% / T 34.4% | G 19.6% / T 80.4% ! | G 78.7% / T 21.3% ! |
| rusher        | G 49.6% / T 50.4%   | G 32.8% / T 67.2% | G 33.0% / T 67.0% | G 18.3% / T 81.7% ! | G 31.3% / T 68.7%   |
| responder     | G 82.5% / T 17.5% ! | G 68.3% / T 31.7% | G 70.4% / T 29.6% | G 75.4% / T 24.6% ! | G 72.8% / T 27.2%   |
| decoyBluffer  | G 80.1% / T 19.9% ! | G 73.5% / T 26.5% | G 73.9% / T 26.1% | G 21.0% / T 79.0% ! | G 87.4% / T 12.6% ! |
| scout         | G 51.9% / T 48.1%   | G 32.4% / T 67.6% | G 30.9% / T 69.1% | G 19.3% / T 80.7% ! | G 32.5% / T 67.5%   |

## Per-Pairing Details

| Guard        | Thief        | Rounds | Guard % | Thief % | Avg Turns | Timeout % | Catch<=3t % | Decoys | Lantern T/G | Blind<Ping % | Bar  |
| ------------ | ------------ | ------ | ------- | ------- | --------- | --------- | ----------- | ------ | ----------- | ------------ | ---- |
| camper       | camper       | 1004   | 73.0    | 27.0    | 13.3      | 0.0       | 64.3        | 0.00   | 0.00/0.06   | 99.9         | PASS |
| camper       | rusher       | 1008   | 62.8    | 37.2    | 14.1      | 3.1       | 58.1        | 0.00   | 0.00/0.06   | 99.7         | PASS |
| camper       | responder    | 1006   | 65.6    | 34.4    | 14.2      | 3.9       | 60.5        | 0.00   | 0.00/0.06   | 99.6         | PASS |
| camper       | decoyBluffer | 1012   | 19.6    | 80.4    | 13.4      | 0.3       | 1.0         | 0.92   | 0.00/0.04   | 100.0        | FLAG |
| camper       | scout        | 1004   | 78.7    | 21.3    | 15.1      | 4.5       | 45.2        | 0.00   | 0.99/0.07   | 99.9         | FLAG |
| rusher       | camper       | 1008   | 49.6    | 50.4    | 12.9      | 0.0       | 23.2        | 0.00   | 0.00/0.00   | 100.0        | PASS |
| rusher       | rusher       | 1040   | 32.8    | 67.2    | 11.9      | 0.4       | 19.9        | 0.00   | 0.00/0.00   | 99.8         | PASS |
| rusher       | responder    | 1021   | 33.0    | 67.0    | 11.8      | 0.1       | 20.5        | 0.00   | 0.00/0.00   | 99.8         | PASS |
| rusher       | decoyBluffer | 1010   | 18.3    | 81.7    | 13.2      | 0.1       | 1.1         | 0.85   | 0.00/0.00   | 99.9         | FLAG |
| rusher       | scout        | 1032   | 31.3    | 68.7    | 12.4      | 0.4       | 13.2        | 0.00   | 0.98/0.00   | 99.9         | PASS |
| responder    | camper       | 1010   | 82.5    | 17.5    | 10.6      | 0.1       | 26.6        | 0.00   | 0.00/1.85   | 99.8         | FLAG |
| responder    | rusher       | 1033   | 68.3    | 31.7    | 10.4      | 0.0       | 43.5        | 0.00   | 0.00/1.47   | 99.9         | PASS |
| responder    | responder    | 1020   | 70.4    | 29.6    | 10.5      | 0.0       | 40.4        | 0.00   | 0.00/1.51   | 99.7         | PASS |
| responder    | decoyBluffer | 1003   | 75.4    | 24.6    | 12.2      | 0.2       | 16.6        | 0.63   | 0.00/2.18   | 100.0        | FLAG |
| responder    | scout        | 1016   | 72.8    | 27.2    | 10.9      | 0.0       | 32.4        | 0.00   | 0.94/0.63   | 99.8         | PASS |
| decoyBluffer | camper       | 1009   | 80.1    | 19.9    | 13.1      | 0.0       | 68.1        | 0.00   | 0.00/0.00   | 100.0        | FLAG |
| decoyBluffer | rusher       | 1004   | 73.5    | 26.5    | 14.4      | 6.8       | 64.2        | 0.00   | 0.00/0.00   | 100.0        | PASS |
| decoyBluffer | responder    | 1006   | 73.9    | 26.1    | 14.6      | 8.2       | 65.2        | 0.00   | 0.00/0.00   | 100.0        | PASS |
| decoyBluffer | decoyBluffer | 1048   | 21.0    | 79.0    | 13.2      | 0.1       | 0.0         | 0.92   | 0.00/0.00   | 100.0        | FLAG |
| decoyBluffer | scout        | 1003   | 87.4    | 12.6    | 16.7      | 15.2      | 59.9        | 0.00   | 1.00/0.00   | 100.0        | FLAG |
| scout        | camper       | 1009   | 51.9    | 48.1    | 12.7      | 0.0       | 20.2        | 0.00   | 0.00/0.00   | 100.0        | PASS |
| scout        | rusher       | 1032   | 32.4    | 67.6    | 12.0      | 0.8       | 20.2        | 0.00   | 0.00/0.00   | 99.8         | PASS |
| scout        | responder    | 1020   | 30.9    | 69.1    | 11.9      | 0.5       | 18.7        | 0.00   | 0.00/0.00   | 100.0        | PASS |
| scout        | decoyBluffer | 1004   | 19.3    | 80.7    | 13.4      | 0.2       | 0.5         | 0.85   | 0.00/0.00   | 99.9         | FLAG |
| scout        | scout        | 1043   | 32.5    | 67.5    | 12.6      | 0.6       | 14.7        | 0.00   | 0.97/0.00   | 99.8         | PASS |

## Win Rate by Layout Preset

`close` skews Guard (62.9% Guard win rate with `lanternGuard = 6`).

| Layout   | Rounds | Guard % | Thief % | Avg Turns | Timeout % | M9 Fallback % | Note                              |
| -------- | ------ | ------- | ------- | --------- | --------- | ------------- | --------------------------------- |
| triangle | 5747   | 51.4    | 48.6    | 12.4      | 0.9       | 0.00          | OK                                |
| wings    | 4550   | 51.9    | 48.1    | 13.2      | 2.6       | 0.00          | OK                                |
| pinwheel | 5464   | 51.4    | 48.6    | 12.9      | 1.0       | 0.00          | OK                                |
| spread   | 5796   | 51.8    | 48.2    | 12.5      | 0.9       | 0.00          | OK                                |
| close    | 3848   | 62.9    | 37.1    | 13.6      | 4.6       | 0.00          | Guard skew (check lanternGuard=6) |
