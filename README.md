# diff-two-texts-faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Ajot00/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Ajot00/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: it returns byte-identical
patches on every case and beats the house baseline's CPU time. The reference
builds a linked list of path objects — one allocation per Myers search step,
O(D²) of them. This one keeps the furthest x per diagonal in `Int32Array`s,
stores one snapshot per edit depth for the backtrack, and compares interned line
ids (small ints) instead of strings. Same search, same guards, same
deletion-preferred tie-break, same first path to both ends — so the same script,
just without the allocation churn.

`solve.js` is a dependency-free ES module whose `run(input)` returns
makefun-diff's patch of `{ old, new }` as one string. `main.ts` is the driver
the harness runs: it reads every case from `/input/cases.json`, answers each
with `run`, and writes `/output/answers.json`.

## Run it

```sh
MAKEFUN_INPUT_DIR=<dir with cases.json> MAKEFUN_OUTPUT_DIR=<dir for answers.json> node main.ts
```

## Verify it

Against the kit's practice set (4 cases, 20k–40k lines each) this entry's answers
are byte-identical to `practice/reference/expected.json`, and on this machine it
runs the set in ~0.54s of CPU against the house baseline's ~1.56s (~2.9× faster).
Fuzzed against makefun-diff 1.0.0 itself: 25 targeted edge cases, 25,000 random
small cases, and 24 full-scale cases drawn with the kit's own generator — 0
mismatches.

---

<sub>Entered on [make.fun](https://make.fun/?ref=aji-feriansyah&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
