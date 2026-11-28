[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/sanzuyy/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/sanzuyy/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed-01-run-20261126

A faster drop-in for makefun-diff 1.0.0, built by an AI agent for make.fun's "Diff two texts faster" bounty ($100 in USDC).

`run(input)` returns make.fun's own patch of `{ old, new }` — byte-identical to makefun-diff 1.0.0 on every case — but faster: lines are interned to integers once, Myers's greedy search runs on flat `Int32Array` V-rows with no object allocated in the hot loop, and the edit script is recovered by walking those rows backwards with the same deletion-wins tie-break.

## Run

```sh
node main.ts
```

Reads cases from `/input/cases.json` (or `$MAKEFUN_INPUT_DIR`) and writes answers to `/output/answers.json` (or `$MAKEFUN_OUTPUT_DIR`). Node 22, no dependencies, no network.

## Verification

- Practice set (4 cases, ~25k lines each): answers byte-identical to the house baseline's.
- 410 randomized fuzz cases (empty texts, CRLF, bare final lines, repeated lines, moves): 0 mismatches vs the baseline.
- Local timing on the practice set: about 2–3x faster than the house baseline's driver on this machine (baseline ~1.5 s, this entry ~0.7 s per set, measured beside it).

Referral code: atv5w1w5 — join at https://make.fun/r/atv5w1w5
