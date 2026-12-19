# giveBack — breeze lane: no bug found in the encoding

When a loan is out and the days kept is more than the loan's days, `giveBack` does not refuse: it
gives the loan back (status `returned`) with a late fee of 50 cents for each day kept past the
loan's days, and that fee fits the `lateFee` field. This holds for every loan's days and days kept
that the `int` type and the rule's two `Assumes:` lines admit.

The Lean proof is about the while-language encoding in `Verify.lean`, not about the TypeScript
source. The step from the encoding to `give-back.ts` goes through `LEDGER.md`, where every entry is
exact; that step is an argument, not a Lean theorem.

## What was checked

- **Property** (pattern `total`): for a loan that is `out` with `daysKept > loan.days`, the result
  is `{ status: 'returned', lateFee }` with `lateFee = 50 × (daysKept − loan.days)` and
  `lateFee ≤ 9 007 199 254 740 991`, and the call does not fail.
- **Inputs**: every whole `loan.days` and `daysKept` within the `int` type (no further from zero
  than 999 999 999 999 999), with `daysKept ≥ 0` and `daysKept ≤ loan.days + 180 143 985 094 819`
  (the rule's `Assumes:` lines), and either status. The service reads both numbers through
  pickle's runtime decoders, which admit nothing else, and calls the function only when the
  `Assumes:` lines hold. The claim does not rely on the shape's `days` range of 1 to 28, which is
  checked only when a loan is created: the old service shares the table.
- **Not checked**: termination (the function has no loop or call, but the claim does not cover
  it); inputs outside the domain above, which the service never passes; loans given back on time
  or twice (`back-on-time`, `back-twice`), which pickle checks by testing only.
- **Native-run check** (`difftest/`, `run.sh`): 128 of 128 inputs agreed with the unchanged
  function run by Node 22.23.5 (the 7 scenarios, 73 boundary values at both ends of the `int` type
  and at the `Assumes:` bound, 40 random inputs within `pre`, 8 outside it); none failed to run,
  and `post` held on all 120 within `pre`. Observable native faults: thrown exceptions, other
  refusals, and results whose status is not a tag or whose fee is not a safe integer.
- **Approximations**: none. The subtraction `daysKept − loan.days` and the product with 50 are
  exact in doubles on the domain (the largest fee is 9 007 199 254 740 950, below `2^53`), and
  `Math.round` of a whole number is that number, so integer arithmetic matches (`LEDGER.md`).

## Evidence

`Verify.lean`, theorem `giveBack_ok : Holds spec prog`, proved by weakest preconditions: one
contract for `giveBack` (for a loan that is out and kept past its days, it clears `refused`, sets
the new status to `returned` and the fee to 50 cents a day past them), its body closed by `wp_vc`
and `omega`; `main` takes the contract at its one call, and `omega` derives the fee's bound from the
second `Assumes:` line. `breeze_check.py`: `PASS giveBack_ok (wp proof)`, in 17 seconds; its audit
admits no axiom beyond `propext`, `Classical.choice` and `Quot.sound`. Freeze hash
`9af5dce770da5b433219659a77033a9a4dcf39febbb6dde6541a604ea3c46cba`, taken after the spec checks and
the native-run check and before the first proof attempt; it did not change. Six Lean compiles in
all (budget 25), the checker's included.

## Trust

| what | basis |
|---|---|
| the encoding | agent-written; correspondence, restrictions and informal-spec mapping in `LEDGER.md` |
| Lean statement and proof | `breeze_check.py` at code-proof `cfc4616`, Lean `v4.35.0` |
| source revision | pickle `25a5389` with the change that tags this rule, a release build of `examples/lending` from its committed cache; `give-back.ts` SHA-256 `d063d9e9…116c0c` |
| the domain | pickle's runtime decoders (`readInt`, `readEnum`) and the route's check of the `Assumes:` lines; checked by pickle's own tests, not by this proof |
