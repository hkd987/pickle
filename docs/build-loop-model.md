# The build loop's TLA+ model

`spec/tla/BuildLoop.tla` is a TLA+ model of the dev build's gate loop. A dev build may ask the
model (the language model) for code. In each round of the loop, pickle runs the gates: the checks
that decide whether to keep the code. It then sends what failed back to the model to rewrite.
TLC, the TLA+ checker, checks that the loop always ends, never wastes a round, and passes only
right code.

## Run the check

| command | configurations | time |
| ------- | -------------- | ---- |
| `bun tools/check-tla.ts` | the two small ones | about 30 seconds |
| `bun tools/check-tla.ts --full` | the two small ones and the large one | about 30 minutes |

`bun run check` runs `bun tools/check-tla.ts`. The check needs Java, and is skipped when Java is
not installed. `bun run deps` fetches the pinned TLA+ tools into `.deps/tla`.

## Change it with the code

pickle builds the loop, and the decisions it takes, from its own spec. When you change one of
these functions, change `spec/tla/BuildLoop.tla` the same way:

| function | what it does | rules in |
| -------- | ------------ | -------- |
| `gateLoop` | runs the rounds | `spec/pickle/features/gate-loop.feature` |
| `repairRound` | sends the failing units back to the model | `spec/pickle/features/gate-loop.feature` |
| `attribute` | decides which unit each failure goes to | `spec/pickle/features/gate-attribution.feature` |
| `roundEnds` | decides whether a round ends the build | `spec/pickle/features/repair-rounds.feature` |
| `waitsFor` | decides which failing functions wait | `spec/pickle/features/repair-rounds.feature` |
| `blameAfter` | remembers which unit went back last, for each scenario | `spec/pickle/features/repair-rounds.feature` |

The `debug-build` skill, in `.claude/skills`, gives the steps. When TLC finds a violation, it
prints a trace. Turn the trace into a regression test in
`packages/compiler/test/regressions.test.ts` before you fix the code.

## What it models

A unit is what the model writes and the loop sends back: the logic of one function, or the step
definitions of one feature. In the TLA+ model, each unit is right or wrong. Each round the gates
run, and no gate fails what is right:
- A wrong body fails its rule's property check, when the rule has a property that can see it.
  Otherwise it fails a scenario about it.
- Wrong steps fail a scenario of their feature. That scenario either runs and fails, or cannot run.
- A function that reaches a wrong one, through the functions it uses, may fail too.

The loop sends each failure to the unit that must change:
- A property failure goes to the logic.
- A scenario that cannot run goes to the steps.
- A scenario that runs and fails goes to the logic. If the logic was the last unit sent back for
  that scenario, it goes to the steps instead.
- A failing function waits while a function it uses is failing too, unless that one can reach it
  back.

The model then rewrites the units sent back, all in one step. pickle makes those calls at once,
since the units sent back in a round do not read each other's new code. A rewrite may come back
right or wrong. In the
perfect-repairer configuration, every rewrite comes back right.

TLC tries every way the functions can use each other, cycles included, and every choice of which
rules have a property. It also tries every first draft, every gate outcome the rules allow, and
every rewrite.

## What must hold

| property | meaning |
| -------- | ------- |
| `Bounded` | the loop runs at most `repairRetries` rounds after the first |
| `Terminates` | every build ends |
| `NoWastedRound` | a round that does not end the build sends something back to the model |
| `HonestBlame` | steps are told "the logic was already corrected" only when it was |
| `SoundPass` | a build that passes has every body and every step definition right |
| `PerfectPasses` | when every rewrite is right, the build passes within `repairRetries` |

`Terminates` is a temporal property. The others are invariants.

## Configurations

| configuration | functions | rewrites | `repairRetries` | states | time |
| ------------- | --------- | -------- | --------------- | ------ | ---- |
| `MCBuildLoop-perfect` | three | always right | 5 | 111,138 | about 25 s |
| `MCBuildLoopPair-any` | two | right or wrong | 3 | 7,594 | about 4 s |
| `MCBuildLoop-any.full` | three | right or wrong | 3 | 1,370,454 | about 30 min |

Each function has one scenario, and there are two features. With three functions, two of the
scenarios share a feature. The times are on a machine with four cores.

Each file `spec/tla/<module>-<name>.cfg` checks the module named before the hyphen:
`MCBuildLoop.tla` or `MCBuildLoopPair.tla`. A file ending `.full.cfg` runs only with `--full`.
The first full run, after both fixes below, found no violation.

## What it found

The first run of the TLA+ model broke two properties. It was written to match the code as it was
then. Both bugs are now fixed in the compiler, each with a regression test in
`packages/compiler/test/regressions.test.ts`.

### A scenario's failure went to the steps, though its logic was never corrected

The loop used to count a scenario's failures, sending odd ones to the logic and even ones to the
steps. But a function that waits for a failing function it uses is not sent back. TLC's trace:
1. `c` uses `a`, and every body is wrong. All three scenarios fail and go to the logic. `c` waits
   for `a`, so only `a` and `b` are rewritten.
2. `c`'s scenario failed again. It was its second failure, so it went to the steps, with "the
   logic was already corrected once". But `c` had never been rewritten.

Right steps were rewritten and wrong logic was not, so the build could run out of rounds. The loop
now remembers which unit went back for each scenario. It records the logic only when the logic
was sent.

### A cycle could starve a function forever

A failing function used to wait for a failing function it uses, unless that one reached it back
*through failing functions*. In this trace, `b`'s checks happened to pass, so the loop missed the
cycle:
1. `a` uses `b`, `b` uses `c`, and `c` uses `a`. Only `c` is wrong.
2. `a`'s property fails, because `a` reaches `c`. `c`'s scenario fails.
3. `c` waits for `a`. `a` is rewritten every round and never passes, because its failure is
   `c`'s, and `c` is never rewritten.

Even when every rewrite was right, the build failed after any number of rounds. Now a function
waits only for one that cannot reach it back at all. So `c` goes back to the model with `a`.

## What the repair budget buys

`repairRetries` in `pickle.json` sets how many rounds may follow the first. The default is 3, so
four rounds in all.

When every rewrite is right, six rounds (`repairRetries` 5) are always enough for three functions
in two features. Five are not. Take a chain: `c` uses `b`, and `b` uses `a`. Every body is wrong,
and both features' steps are wrong. Each function waits for the one it uses, and a failing
scenario goes to the logic before the steps. So the build needs six rounds.

The default covers the common case, where most units pass on their first draft. A project whose
worst case is deeper can raise `repairRetries`.

## What it does not model

- **Rule trees.** They are built before the loop, and the loop does not repair them.
- **Release builds.** A release build never asks the model. It runs one round and repairs
  nothing. The model port keeps it from reaching a model: the command line binds `noModel`, and
  the end-to-end tests check this with an empty cache.
- **The cache.** A unit is saved only when it passed the last round, and a cached unit is gated
  like any other.
- **Template faults.** A failure in code a template wrote, or a test harness that could not report,
  is pickle's own fault. It stops the build, and never goes to the model.
