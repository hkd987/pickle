# What a passing build claims, and what it trusts

A model writes part of every app pickle builds, and checks decide whether to keep what it wrote.
This page says, in one place, what a build that passes has shown, what it takes on trust, and
where the gaps are. It follows the shape of [Rattle's threat
model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md): the
guarantee, the trusted base, what is not trusted, and the known holes.

Every claim here is about **testing, not proof**, unless a rule's report says otherwise. Property
checks try sampled inputs, and scenarios are examples. A rule tagged `@prove` can also be proved by
Leadline, on its model of the function; its report then has the assurance `proved-on-model`
([ADR 0018](adr/0018-proofs-on-the-model.md)). No rule is proved on the code itself.

## What a passing build guarantees

When a build ends with `build verified`, all of these held for the code it wrote:
- **The type check** passed on the whole app, with TypeScript's strict settings.
- **The lints** passed: the logic lint on every body (synchronous, no `throw`, `try`, classes,
  `any`, type assertions, I/O, time or randomness), the workflow lint on every workflow, and the
  steps lint on every step definitions file. The rules are in `packages/adapters/src/code.ts`.
- **A property check** passed for every rule whose tree has a pattern, on sampled inputs inside
  the ranges the rule assumes and the shape allows.
- **Every scenario** passed, each against a fresh app.
- **No rule was refuted.** Once the gates passed, the prover was asked about every rule tagged
  `@prove`, and it refuted none. A rule it proved has a proof that Leadline re-checked in this
  build.
- **Each rule's scenarios called what its tree names.** When every scenario of a rule passed
  without calling the operation or function its tree names, or a function that uses it, the rule
  fails and the next dev build asks for its tree again.

A release build (`--release`) also guarantees that no model was asked anything: it binds a model
port that refuses every request, so the build reads only the committed cache, and two checkouts of
the same commit build the same app byte for byte ([ADR 0003](adr/0003-release-builds-call-no-model.md)).
The e2e gate builds a release with an empty cache to prove a release cannot reach a model.

## What is trusted

A build is only as right as these. A mistake in any of them can pass every gate.
- **The rule tree as a reading of the rule.** A model writes the tree, but no check can tell
  whether it means what the rule's author meant. pickle reads the tree back in plain words, the
  `read as:` line, and the spec owner must read it. pickle writes that sentence from the tree
  itself, so it never claims more than the tree checks.
- **The templates.** Everything outside the model's three outputs is written by templates, built
  from `spec/pickle/features` into `packages/core/src/self` and reviewed once.
- **The runtime, the profile, the UI library and the design module.** They are copied into each
  app byte for byte ([ADR 0004](adr/0004-runtime-copied-into-each-build.md),
  [ADR 0016](adr/0016-a-design-library-for-a-service-s-screens.md)). The build type-checks them
  with the app but does not test them; their own packages' tests and the examples' acceptance
  tests do.
- **The checkers.** TypeScript, the Gherkin parser, the step-expression matcher, fast-check, the
  test harness in `packages/testkit` and `packages/adapters`, and Bun.
- **Leadline's model of a function, for a rule reported `proved-on-model`.** Leadline's proof
  lane, run by an agent, writes a model of the function in Lean and proves the rule on it. In every
  build Leadline re-checks the proof with Lean and code-proof's Breeze checker, at the commit
  `leadline.json` pins; its hashes show that neither the rule nor the function changed since; and
  it runs the model and the live function side by side on the proof's sample inputs. Nothing
  proves that the model computes what the TypeScript does: the proof's `LEDGER.md` argues it, one
  construct at a time.
- **Leadline's reading of a rule's words.** The identity port normalises each rule's text and
  reads its `Assumes:` lines, and a rule's key is made from what it gives.
- **How rules are found.** A scenario belongs to the rule it sits under, by its line in the
  feature file, and a rule is known by its `@id`. A rule that moves keeps its id; a scenario
  moved out of its rule stops counting for it.
- **The committed cache.** An entry is used only when its key matches what the build would ask
  for, so a stale entry is never used. Every entry is sealed with a digest, and a build or
  `pickle check` refuses an entry whose digest is missing or does not match. Anyone can work a
  digest out, so the seal shows an edit; it does not prevent one
  ([ADR 0017](adr/0017-sealed-cache-entries.md)). See the holes below.
- **The hand-written parts of pickle:** the command line's wiring, the adapters and the tools.

## What is not trusted

The model's output: logic bodies, step definitions and rule trees. The gates check bodies and
steps, the misbound gate checks what a tree names, and the spec owner checks what a tree says.
None of it is kept unless it passed, and a release build never asks for more.

## Known holes

Each of these can let a wrong app pass every gate.
- **A step that checks nothing.** The model writes the step definitions. Nothing checks that a
  `Then` step asserts anything, so a scenario can pass without testing its outcome. The build
  loop's TLA+ model ([docs/build-loop-model.md](build-loop-model.md)) assumes wrong steps always
  fail a scenario.
- **A rule with no pattern.** Its tree reads "the rule's scenarios must pass", so it has no
  property check, and only its scenarios cover it.
- **Sampling.** A property check tries as many inputs as `propertyRuns` in `pickle.json` says
  (200 in the examples). The acceptance tests once found a rounding error on very large totals
  that every gate had passed, because the checks drew from a narrower range than the app accepted.
  The checks now draw from the whole range an `int` or money can hold, ends included, but a bug
  that only a few inputs in that range show can still be missed.
- **A misread rule.** When a tree is wrong and its `read as:` line is approved without care,
  every later check verifies the wrong claim.
- **A cache entry edited by hand, and sealed again.** An edit that leaves the digest alone fails
  the build and `pickle check` with `cache-entry` errors. An edit made by someone who also works
  out the new digest passes both. The gates still run on the edited body, and `CODEOWNERS` asks
  for a named reviewer on any change under `.pickle/cache`; nothing signs an entry yet. Each entry
  written since the seal came in records its `origin`: the unit's status when it was saved and
  the model the settings named. Entries sealed by the one-time migration have no origin, and no
  entry records pickle's own version, because pickle has had no release yet.
- **A carried body.** A dev build may keep a body when only what it reads changed; it then handles
  a new case the way its old code happens to, until a gate fails
  ([ADR 0011](adr/0011-carrying-bodies-forward.md)). A release never carries a body.
- **A tree bound to the wrong function, where the misbound gate cannot see.** The gate needs
  passing scenarios that call something. It does not check a rule with no scenarios, a rule whose
  scenarios ran the command line, or, in a service, a rule whose tree names a function rather
  than an operation.
- **A rule tagged `@prove` that is not proved.** It passes like any other rule, with the
  assurance `checked`; the summary's `proof:` line says why it was not proved. A project with no
  `leadline.json` proves nothing, and its build still passes.

## The check from outside

Passing the gates does not prove an app does what was meant. Each example therefore has a
hand-written acceptance test that runs the built app against a real database and checks the
intended behaviour ([docs/acceptance.md](acceptance.md)). Every gap those tests found is written
up there, with what changed.
