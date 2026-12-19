# 20. A dev build asks the model for independent pieces at once

Status: accepted.

## Context

A dev build asked the model for one piece at a time. A call to the `claude` command takes from 2 to
20 seconds, so a new project waited on each call in turn. A dev build of team-tracker from an empty
cache made 26 calls and took 123 seconds, nearly all of it waiting.

Most of those calls do not depend on each other:
- each rule tree is read from its own rule;
- each logic body and each feature's step definitions need the rule trees, but not each other;
- the units a repair round sends back do not read each other's new code, since who waits for whom
  is decided before any is rewritten.

## Decision

**pickle asks for independent pieces together.** Three rules in `spec/pickle` say so:
- `prepare-units` asks for every rule tree at once;
- `build-project` writes every first draft, logic and steps, at once, once the trees are in;
- `repair-round` reports its lines and keeps its rejected files in order, then rewrites every
  unit it sends back at once.

Every list keeps its order, so the report, the cache and a release build are the same as before.

**At most 4 calls run at once.** The compiler's session lets a call start only when fewer than 4
are running, first come first served. `PICKLE_MODEL_CALLS` sets another number, from 1 to 999.

## Consequences

- A dev build of team-tracker from an empty cache took 48 seconds instead of 123, with three
  gate rounds both times. To the end of its first round, the same 22 calls took 29 seconds at 4
  at once and 85 at one.
- What is left is the slowest single call, about 15 seconds for one feature's step definitions,
  and the rounds. Rounds cannot overlap, since each repair waits for the gates.
- The same calls are made, so a build costs the same.
- The `model:` lines of a dev build can come in a different order from one build to the next. The
  `repair:` and `wait:` lines of a round still come in order, and a release build prints none.
- A provider that limits the rate of calls may refuse some. Set `PICKLE_MODEL_CALLS=1`.
- The TLA+ model of the loop is unchanged. It already rewrote a round's units in one step, and no
  decision of the loop depends on the order of the calls.
- Two compiler tests use a model that answers slowly and count the calls running at once. A body
  regenerated to ask one piece at a time fails them.
