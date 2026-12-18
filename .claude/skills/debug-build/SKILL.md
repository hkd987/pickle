---
name: debug-build
description: Find out why a pickle build of spec/pickle, an example or a test project failed, repaired the same thing twice, asked a question, or wrote something unexpected, and fix the cause in pickle. Use when a build or an e2e test fails, when a test passes alone but fails under Nx or CI, or when changing the build loop (gateLoop, waitsFor, attribute), which has a TLA+ model.
---

# Debugging a pickle build

Start from the smallest project that fails. `examples/hello` is the smallest service, and a library
fits in three files (see `packages/compiler/test/build.test.ts`).

## Where to look

| what                                  | where                                                    |
| ------------------------------------- | -------------------------------------------------------- |
| the log: `model:`, `gates: round`, `repair:`, `wait:` lines, then a line per rule | the build's output |
| every rule's verdict, every unit's status (`reused`, `generated`, `repaired`) and attempts, failures, questions, problems, model calls, cost | `.pickle/build/report.json` in the project |
| each body that went back to the model, with all its failures | `.pickle/build/rejected/round-<n>/` in the project |
| the generated app, its contract and its gate harnesses | `.pickle/build/app` and `.pickle/build/harness` in the project |
| what a release build may use | `.pickle/cache` in the project: `rule-trees`, `logic`, `steps`, `examples` |

Run `bun run pickle check --dir <project>` first: anything it reports, a build stops on too.

## Common causes

- **"not in the cache" on a release build.** Something in a cache key changed since the last dev
  build: a rule's text, a function's reads, the shape, or a feature file. Run a dev build and commit
  the cache. A release build never asks a model: never make it.
- **`cache-entry` errors.** An entry's digest is missing or does not match what it holds, so
  someone or something changed it after pickle wrote it (a hand edit, a merge, a script). Restore
  it from git, or delete it and run a dev build. Do not reseal it by hand: the seal is what shows
  the change (docs/trust.md).
- **`assumptions-leave-no-input`.** The `Assumes:` lines of the rules about one operation, taken
  together, leave an empty range. The message names the rules; fix their assumptions.
- **The same repair twice.** Read the rejected files, not just the log line. Fix the rule, the
  template or the prompt; never add repair rounds (CLAUDE.md).
- **A test fails only under Nx or CI.** Compare the environment before the code. Nx sets
  `FORCE_COLOR`, and a spawned command inherits the whole environment unless given `env`.
  `tools/stage2.ts` shows how to spawn with colour off.
- **Generated code differs between two builds of one commit.** Run `bun tools/stage2.ts` to see
  which files, and `bun tools/self-host.ts --check` for pickle's own modules.

## Fixing it

Fix the source, never the test or the generated code. Add a test that fails without the fix to
that package's `test/regressions.test.ts`, with a comment saying what used to happen, e.g.
`packages/compiler/test/regressions.test.ts`. If the fix is in `packages/core/src/self`, go through
the `change-self-hosted` skill instead.

## Changing the build loop

`spec/tla/BuildLoop.tla` models the loop (`gateLoop` and `repairRound`, in
`spec/pickle/features/gate-loop.feature`) and the decisions it asks for, which pickle also builds
from its own spec: the blame (`attribute`, in
`spec/pickle/features/gate-attribution.feature`) and the rounds (`roundEnds`, `waitsFor` and
`blameAfter`, in `spec/pickle/features/repair-rounds.feature`). Change those through the
`change-self-hosted` skill, and change the model with them:
1. Read [docs/build-loop-model.md](../../../docs/build-loop-model.md): what is modelled, the
   invariants, and what TLC found before.
2. Change `spec/tla/BuildLoop.tla` the same way as the code.
3. `bun tools/check-tla.ts` runs the small configurations in a few seconds;
   `bun tools/check-tla.ts --full` adds the large one, which takes much longer.
4. When TLC reports a violation, it prints a trace: turn it into a regression test in
   `packages/compiler/test/regressions.test.ts` before you fix the code.
