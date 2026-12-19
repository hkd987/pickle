# 18. Proofs stay on Leadline's model of a function; no provable subset is required

Status: accepted.

## Context

A rule tagged `@prove` asks for more than a property check: a proof that the rule holds for every
input. Leadline proves a rule on a model of the function, written in Lean, and re-checks the
committed evidence in CI with no model call. A proof on the code itself would need the code to stay
inside a subset a prover can reason about: no loops or reassignment; conditionals, records and
unions; arithmetic on `int` and money.

Requiring that subset only pays if most bodies already fit it, or can be made to fit by asking the
model for it. So we counted.

## What we counted

Every logic body in the seven committed caches (`spec/pickle` and the six examples), 360 bodies,
parsed with the TypeScript compiler and sorted by what each uses:

| | bodies | share |
| --- | ---: | ---: |
| the subset as stated: no loops, no reassignment, no mutation, no list functions, no text work, no ports | 58 | 16% |
| the same, but walking lists with `map`, `filter`, `some` and the like | 101 | 28% |
| the same, with text work too | 137 | 38% |

What keeps the rest out: 218 bodies call list functions, 193 loop, 175 mutate a list or map, 105
reassign a variable, 95 work on text, 33 reach a port.

pickle's own compiler is mostly walking lists and building text, so most of its bodies fall outside
the subset. The examples' operations are closer: of the 12 example bodies that reach no port, 9 fit
the strict subset, and the one rule tagged `@prove` (the pilot's `never-negative`, on
`applyCoupon`) is among them.

## Decision

**No provable subset is required, and no lint enforces one.** Too few bodies fit to make the subset
a rule for pickle's own code, and a lint with no prover behind it would cost repairs and prove
nothing.

**A proof is reported as on the model.** Leadline's lane stays the way a rule is proved. A rule it
proves is reported as `proved on model`, never `proved on code`, because the Lean model is written
from the function, not compiled from it. A rule with no proof is `checked`: its scenarios and its
property check passed.

## The prover port

A build asks for proofs through a port, `prover`, so pickle names no prover in its core
([features/proofs.feature](../../spec/pickle/features/proofs.feature)):
- **When.** Once the gate loop has passed, a build sends the prover each rule at the proved level
  that has a tree, with the operation or function the tree names. A build whose gates failed asks
  nothing: a proof about code that is not accepted proves nothing.
- **What comes back.** A verdict for each rule: `proved-on-model`, `proved-on-code`, `refuted` or
  `not-proved`, with its reason in words.
- **What it changes.** A refuted rule fails, with the failure line `rule <id>: the prover refuted
  it: <reason>`, and the build fails with it. A rule not proved fails nothing: its scenarios and
  property check still passed. Every rule that passed has an `assurance` in `report.json`:
  `proved-on-model`, `proved-on-code`, or `checked`. The summary prints a `proof:` line under each
  rule the prover was asked about.

**Leadline is the first adapter.** A project opts in with a `leadline.json` beside `pickle.json`,
whose globs point at the app the build writes: the Leadline copies of the feature files in
`.pickle/build/app/features` and the logic in `.pickle/build/app/src/logic`. The adapter runs
`leadline verify --json` in the project's folder. Leadline re-checks each proof committed under
`.leadline/evidence` and compares the hashes of the rule and the function with those the proof
was made for. It never asks a model, so a release build asks it too. A project without a
`leadline.json` gets `not-proved` for each rule, with the reason. Making a proof is Leadline's
proof lane, run by an agent; pickle only reads what it committed.

Leadline's states map to pickle's verdicts this way: `proved` is `proved-on-model`; `refuted` is
`refuted`; `missing`, `stale`, `inconclusive`, `recheck-failed` and `unresolved` are `not-proved`,
each with Leadline's reason.

## The first proof

The pilot's `discount-never-negative` ("A discount never makes the cart total negative and never
raises it") is proved on the model, in `examples/pilot/.leadline/evidence`. Leadline's proof lane
ran code-proof's Breeze lane on `applyCoupon`, as a release build writes it:
- **The model.** `applyCoupon` in Breeze's while language, every construct marked `exact` in the
  ledger. The domain comes from the `Assumes:` lines and from pickle's runtime: the service reads
  the total with `readMoney`, the percent with `readInt` and the status with `readEnum`, and calls
  the function only when the `Assumes:` lines hold. On that domain the double arithmetic of
  `total * (100 - percent)` and `Math.floor(x / 100)` is exact, so integer arithmetic matches it.
- **The proof.** `applyCoupon_ok : Holds spec prog`, by weakest preconditions, which Breeze's
  checker passes in about 20 seconds. Its differential test ran the model and the TypeScript on 93
  inputs, and they agreed on all of them.
- **The re-check.** Every build of the pilot runs `leadline verify`, which compiles the proof again
  with Lean, unless this machine already checked the same files, and runs the differential test
  against the function the build wrote. `bun tools/fetch-deps.ts` fetches code-proof at the pinned
  commit and installs Lean with Leadline's `install-lean.sh`. The adapter points Leadline at that
  copy when the project has none of its own, and adds elan's folder to the PATH it passes. Without
  Lean, Leadline cannot re-check, and the rule is `not-proved` with its reason. The e2e gate expects
  `proved-on-model`, so CI fails if the re-check cannot run.

The proof covers one rule. The pilot's other two rules are `checked`: their scenarios and property
checks passed.

## The second proof

Lending's `back-late` ("Giving back a loan that is out, kept for more days than the loan's days,
makes it returned with a late fee of 0.50 for each day kept past the loan's days", pattern `total`)
is proved on the model too, in `examples/lending/.leadline/evidence`. It differs from the first in
three ways:
- **A union result.** `giveBack` returns a refusal or a record. The model writes a `refused` flag
  and, when it is clear, the new status's tag and the fee, and the claim says the call does not
  refuse and returns `returned` with a fee of `50 × (days kept − loan's days)` that fits the
  `lateFee` field.
- **A bound that ties two inputs.** The second `Assumes:` line bounds the days kept by the loan's
  days plus 180,143,985,094,819. That bound is what keeps `lateDays * 50` below `2^53`, so the
  double arithmetic is exact, and what keeps the fee within its field. The route checks it against
  the loan it loaded before calling.
- **A domain wider than the shape's.** The shape holds a loan's days to 1 to 28 when a loan is
  made, but the table is shared with the old service, so the claim covers every `int`.

Breeze's checker passes `giveBack_ok` in about 17 seconds. The differential test ran the model and
the TypeScript on 128 inputs, and they agreed on all of them. `lending-differential.test.ts` expects
`proved-on-model`, so CI fails if the re-check cannot run. The rule was proved because a person
chose it. Lending's other two rules are `checked`.

## When to look again

If a prover that works on TypeScript itself becomes available, its first target is the strict
subset, which already covers most example operations. Count again then, and consider a lint that
asks the model for a body inside the subset when a rule is tagged `@prove`.
