# What a passing build claims, and what it trusts

A language model (the model) writes part of every app pickle builds. Checks called gates decide
whether pickle keeps what it wrote. This page says what a build that ends with `build verified`
has shown, what it takes on trust, and where the gaps are.

In short, a passing build is **tested, not proved**. Property checks try sampled inputs, and
scenarios are examples. The exception is a rule tagged `@prove` that Leadline proves. Its report
then has the assurance `proved-on-model`: the rule is proved on Leadline's model of the function,
not on the code itself ([ADR 0018](adr/0018-proofs-on-the-model.md)).

The page follows the outline of [Rattle's threat
model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md): the
guarantee, what is trusted, what is not, and the known holes.

## What a passing build guarantees

A few words first:
- The **shape file** declares an app's data, operations and functions.
- A **rule tree** is the model's restatement of a rule as a claim a program can check. Its
  **pattern** is the kind of claim, such as a bound on a result.
- A **logic body** is the code of one operation or function.
- A **dev build** may ask the model for code. A **release build** never does.

When a build ends with `build verified`, all of these held for the code it wrote:
- **The type check** passed on the whole app, with TypeScript's `strict` settings.
- **The lints** passed. The logic lint checks every logic body: it must be synchronous, with no
  `throw`, `try`, class, `any`, type assertion, I/O, time or randomness. The workflow lint checks
  every workflow (a library function that calls ports). The steps lint checks every step
  definitions file. The rules are in `packages/adapters/src/code.ts`.
- **A property check** passed for every rule whose tree names an operation or a function. It
  called it on sampled inputs, inside the ranges the rule assumes and the shape file allows. Each
  call returned a value of its declared type, or a refusal the shape lists, without throwing. When
  the tree has a pattern, the pattern held too.
- **Every scenario** passed, each against a fresh app.
- **Each rule's scenarios called what its tree names.** Sometimes every scenario of a rule passes
  without reaching the operation or function its tree names, or a function that uses it. pickle
  then calls the rule misbound. The rule fails, and the next dev build asks the model for its tree
  again.
- **No rule was refuted.** Once the gates passed, pickle asked the prover about every rule tagged
  `@prove`, and it refuted none. For each rule it proved, Leadline re-checked the proof for this
  build, unless the same files had already passed on this machine.

## What a release build adds

A release build (`pickle build --release`) also guarantees that no model was asked anything. It
binds a model port that refuses every request (`noModel`, bound in `packages/cli/src/wiring.ts`).
So it builds only from the committed cache, `.pickle/cache`, and runs every gate again, unless
that gate already passed on the same bytes on this machine (see the kept passes below). Two
checkouts of the same commit build the same app, byte for byte
([ADR 0003](adr/0003-release-builds-call-no-model.md)).

The end-to-end tests check both on the pilot example (`packages/e2e/test/m0-pilot.test.ts`). A
release with an empty cache fails without asking a model, even with a model provider set. Two
checkouts build identical apps.

## What is trusted

A build is only as right as these. A mistake in any of them can pass every gate.
- **The rule tree as a reading of the rule.** The model writes the tree, and no check can tell
  whether it means what the rule's author meant. So pickle prints the tree back in plain words, on
  the rule's `read as:` line, and the spec owner must read it. pickle writes that line from the
  tree itself, so it never claims more than the tree checks.
- **The templates.** Templates write everything except the model's three outputs: logic bodies,
  rule trees and step definitions. They are built from `spec/pickle/features` into
  `packages/core/src/self`, and reviewed once.
- **The code copied into each app.** The runtime, the profile and the UI library are copied in
  byte for byte ([ADR 0004](adr/0004-runtime-copied-into-each-build.md),
  [ADR 0016](adr/0016-a-design-library-for-a-service-s-screens.md)). The build type-checks them
  with the app, and a service's scenarios run on the runtime and the profile. No gate tests them
  for their own sake. Their own packages' tests and the examples' acceptance tests do.
- **A project's own adapters**, such as its logger or its design
  ([ADR 0008](adr/0008-adapters-a-project-plugs-in.md)). They are copied in the same way and
  type-checked. The scenarios never run them: they use the profile's adapters instead
  (`packages/adapters/src/tests.ts`). Only tests outside the build can test them.
- **The checkers.** TypeScript, the Gherkin parser, the step-expression matcher, fast-check, the
  test harness in `packages/testkit` and `packages/adapters`, and Bun.
- **Leadline's model of the function, for a rule reported `proved-on-model`.** An agent runs
  Leadline's proof lane, which writes a model of the function in Lean and proves the rule on it.
  Nothing proves that Leadline's model computes what the TypeScript does. The proof's `LEDGER.md`
  argues it, one construct at a time. In every build, Leadline:
  - re-checks the proof with Lean and code-proof's Breeze checker, at the commit `leadline.json`
    pins, unless the same files had already passed on this machine;
  - compares hashes, to show that neither the rule nor the function changed since the proof;
  - runs Leadline's model and the live function side by side on the proof's sample inputs.
- **Leadline's reading of a rule's words.** The identity port normalizes each rule's text and
  reads its `Assumes:` lines. A rule's cache key is made from what it gives.
- **How scenarios are matched to rules.** A scenario belongs to the rule it sits under, by its line
  in the feature file. A rule is known by its id: its `@id` tag, or a slug of its name when it has
  none. A rule that moves keeps its id. A scenario moved out of its rule stops counting for it.
- **The committed cache.** A build reuses an entry only when its key matches what the build would
  ask for. A dev build may also carry a body forward from an older key (see the holes below).
  Every entry is sealed with a digest, and a build or `pickle check` refuses an entry whose digest
  is missing or does not match. Anyone can work a digest out, so the seal makes an edit evident,
  not impossible ([ADR 0017](adr/0017-sealed-cache-entries.md)).
- **Kept passes.** A gate that passed is kept in `.pickle/build/gates`, under a hash of every byte
  the run read. A later build with the same hash reuses the pass and does not run that gate. This
  rests on the gates being deterministic, and on each key covering all a run reads
  ([ADR 0019](adr/0019-keeping-gate-passes.md)). Only passes are kept. A fresh checkout, as in CI,
  keeps none and runs every gate; so does deleting `.pickle/build/gates`.
- **The incremental type check.** A type check that does run checks again only the files that
  changed and those a change can reach. It trusts TypeScript's incremental mode to find them
  ([ADR 0021](adr/0021-kept-builds-and-incremental-types.md)).
- **Kept builds.** A build that passed and asked no model is kept with a hash of what it read.
  That is every file in the project's folder, pickle's own source, the installed packages'
  versions, Bun's version and the variables a build reads. `pickle build` with the same hash
  prints the kept summary, says it did not run, and runs no gate. A project with a
  `leadline.json` always builds, and so does any build with `PICKLE_ALWAYS_BUILD=1` set
  ([ADR 0021](adr/0021-kept-builds-and-incremental-types.md)).
- **The hand-written parts of pickle:** the command line's wiring, the adapters and the tools.

## What is not trusted

The model's output: logic bodies, step definitions and rule trees. The gates check bodies and
steps. The misbound check checks what a tree names, and the spec owner checks what a tree says.
pickle keeps none of it unless it passed, and a release build never asks for more.

## Known holes

Each of these can let a wrong app pass every gate.
- **A step that checks nothing.** The model writes the step definitions, and nothing checks that a
  `Then` step asserts anything. So a scenario can pass without testing its outcome. The build
  loop's TLA+ model ([docs/build-loop-model.md](build-loop-model.md)) assumes wrong steps always
  fail a scenario.
- **A rule with no pattern.** Its tree reads "the rule's scenarios must pass". Its property check
  shows only that each call returns a value of its declared type, without throwing. What the rule
  says is covered by its scenarios alone. Bugs planted in the examples found 12 breaks no scenario
  notices ([planted-bugs.md](planted-bugs.md)).
- **A rule about a workflow.** It gets no property check at all, only its scenarios
  ([ADR 0009](adr/0009-workflows-over-ports.md)).
- **Sampling.** A property check tries as many inputs as `propertyRuns` in `pickle.json` says
  (200 in the examples). The acceptance tests once found a rounding error on very large totals
  that every gate had passed. The checks had drawn from a narrower range than the app accepted.
  They now draw from the whole range an `int` or money value can hold, ends included. A bug that
  only a few inputs in that range show can still be missed.
- **A misread rule.** If a tree is wrong and nobody catches it on its `read as:` line, every later
  check tests the wrong claim.
- **A cache entry edited by hand, and sealed again.** An edit that leaves the digest alone fails
  the build and `pickle check` with `cache-entry` errors. An edit by someone who also works out
  the new digest passes both. The gates still run on the edited body, but nothing signs an entry
  yet.

  `.github/CODEOWNERS` names a reviewer for any change under `.pickle/cache`. It applies once
  branch protection requires a code owner's review. Each entry saved since the seal came in also
  records its `origin`: the unit's status when it was saved and the model that wrote it. Entries
  older than that record only the model. No entry records pickle's own version,
  because pickle has had no release yet.
- **A carried body.** A dev build may keep a logic body or step definitions when only what they
  read changed. The carried code then handles a new case the way it happens to, until a gate fails
  ([ADR 0011](adr/0011-carrying-bodies-forward.md)). A release never carries anything.
- **A tree bound to the wrong function, where the misbound check cannot see.** The check needs
  passing scenarios that call something. It skips a rule with no scenarios, and a rule whose
  scenarios ran the command line. In a service, it skips a rule whose tree names a function
  rather than an operation.
- **A kept pass whose key leaves something out.** A property check's key covers the files its
  imports reach, as Bun resolves them. A check that read a file some other way, or imported one by
  a name made at run time, could change its verdict without changing its key. Logic may do no
  I/O, and the testkit and the runtime do neither today. A scenario that passes only sometimes is
  also kept once it passes, until the app changes.
- **A kept build whose hash leaves something out.** The hash does not look inside `node_modules`
  folders. In pickle's own, it covers the version each installed package declares, so an edit
  that keeps the version is not seen. In one in the project's folder, it covers only the
  project's own files, such as its lock file. After such an edit, set `PICKLE_ALWAYS_BUILD=1`.
- **A rule tagged `@prove` that is not proved.** It passes like any other rule, with the assurance
  `checked`. The summary's `proof:` line says why it was not proved. A project with no
  `leadline.json` proves nothing, and its build still passes.

## The check from outside

Passing the gates does not show that an app does what was meant. So each example also has a
hand-written acceptance test. It runs the release build the way a client would, and checks the
intended behaviour ([docs/acceptance.md](acceptance.md)). That page lists every gap those tests
found, and what changed.
