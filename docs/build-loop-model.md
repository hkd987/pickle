# The build loop's TLA+ model

`spec/tla/BuildLoop.tla` models the dev build's gate loop, and the decisions it asks pickle's own
functions for. pickle builds the loop and those decisions from its spec: `gateLoop` and
`repairRound` from `spec/pickle/features/gate-loop.feature`, `attribute` from `spec/pickle/features/gate-attribution.feature`, and
`roundEnds`, `waitsFor` and `blameAfter` from `spec/pickle/features/repair-rounds.feature`. Change
the model with the rules and the loop. `bun run check` runs TLC on it through `tools/check-tla.ts` (it skips the
check when Java is not installed; `bun run deps` fetches the pinned TLA+ tools).

## What it models

Each function's body is right or wrong, and so are each feature's step definitions. Each round the
gates run, and no gate fails what is right:
- A wrong body fails the property of its rule, when the rule has a property that can see it.
  Otherwise it fails a scenario about it.
- Wrong steps fail a scenario of their feature, which either runs and fails or cannot run.
- A function that reaches a wrong one through the functions it uses may fail too.

The loop sends each failure to the unit that must change:
- A property failure goes to the logic.
- A scenario that cannot run goes to the steps.
- A scenario that runs and fails goes to the logic, unless the logic was the last unit sent back
  for it. Then it goes to the steps.
- A failing function waits for a failing function it uses, unless that one can reach it back.

The model then rewrites the units sent back. A rewrite may come back right or wrong, or always
right in the perfect-repairer configuration.

TLC tries every use graph on the functions, cycles included, and every choice of which rules have
properties. It also tries every first draft, every gate outcome the rules allow and every rewrite.

## What must hold

| property        | meaning                                                                              |
| --------------- | ------------------------------------------------------------------------------------ |
| `Bounded`       | the loop stops within `repairRetries`                                                  |
| `Terminates`    | every build ends                                                                       |
| `NoWastedRound` | a round that does not end the build sends something back to the model                 |
| `HonestBlame`   | steps are told "the logic was already corrected" only when it was                      |
| `SoundPass`     | a build that passes has every body and every step definition right                    |
| `PerfectPasses` | when every rewrite is right, the build passes within the budget                        |

## Configurations

| config                     | size                                   | repairer      | budget | states    | time        |
| -------------------------- | -------------------------------------- | ------------- | ------ | --------- | ----------- |
| `MCBuildLoop-perfect`      | three functions, three scenarios, two features | always right  | 5      | 111,138   | about 25 s  |
| `MCBuildLoopPair-any`      | two functions, two scenarios, two features     | right or wrong | 3     | 7,594     | about 4 s   |
| `MCBuildLoop-any.full`     | three functions, three scenarios, two features | right or wrong | 3     | 1,370,454 | about 30 min |

`bun run check` runs the first two. `bun tools/check-tla.ts --full` adds the third. Its first run,
after both fixes below, found no violation; the time is with all four cores of the machine it ran on.

## What it found

The first run of the model, written to match the code as it was, broke two properties. Each is now
fixed in the compiler, with a regression test in `packages/compiler/test/regressions.test.ts`.

**A scenario's failure went to the steps although its logic was never corrected.** The loop counted
a scenario's failures, sending odd ones to the logic and even ones to the steps. A function that
waits for a failing function it uses is not sent back. TLC's trace:
1. `c` uses `a`, and every body is wrong. All three scenarios fail and go to the logic. `c` waits
   for `a`, so `a` and `b` are rewritten.
2. `c`'s scenario fails again: its second failure, so it went to the steps, with "the logic was
   already corrected once". `c` had never been rewritten.

Right steps were rewritten, and wrong logic was not, so the build could run out of rounds. The loop
now remembers which unit went back for each scenario, and records the logic only when the logic was
actually sent.

**A cycle could starve a function forever.** A failing function waited for a failing function it
uses unless that one reached it back *through failing functions*. In the trace below, `b`'s checks
happened to pass, so the cycle went unseen:
1. `a` uses `b`, `b` uses `c` and `c` uses `a`. Only `c` is wrong.
2. `a`'s property fails, because `a` reaches `c`. `c`'s scenario fails.
3. `c` waits for `a`. `a` is rewritten every round and never passes, because its failure is `c`'s,
   and `c` is never rewritten.

With a perfect repairer the build still failed after any number of rounds. A function now waits
only for one that cannot reach it back at all. A failing function that might be failing because of
it goes back to the model with it.

## What the budget buys

With every rewrite right, six rounds (`repairRetries` 5) are always enough for three functions in
two features. Five are not: take a chain `c` uses `b` uses `a`, with every body wrong and both
features' steps wrong. Each function waits for the one it uses, and a scenario that fails goes to
the logic before the steps, so the build needs six rounds. The default budget of four rounds
(`repairRetries` 3) covers the common case: most units pass on their first draft. A project whose
worst case is deeper can raise `repairRetries`.

## What it does not model

- Rule trees: they are built before the loop and are not repaired.
- Release builds: a release runs one round and repairs nothing. That a release never reaches a
  model is held by the provider port. The CLI binds `noModel`, and the e2e gate checks it with an
  empty cache.
- The cache: a unit is saved only when it passed the last round, and a cached unit is gated like
  any other.
- Template faults: a failure in template output stops the build and is never sent to the model.
