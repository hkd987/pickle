# applyCoupon — breeze lane: no bug found in the encoding

When the cart's total is 0 or more (and within the `money` type's limit), the percent is from 0 to
100 and the status is one of the three the type allows, `applyCoupon` returns a new total that is
0 or more and at most the cart's total: a discount never makes the total negative and never raises
it.

The Lean proof is about the while-language encoding in `Verify.lean`, not about the TypeScript
source. The step from the encoding to `apply-coupon.ts` goes through `LEDGER.md`, where every entry
is exact; that step is an argument, not a Lean theorem.

## What was checked

- **Property**: `0 ≤ applyCoupon(input).total ≤ input.cart.total` (the rule's two halves,
  pattern `bounds`).
- **Inputs**: every whole `total` from 0 to 9 999 999 999 999 cents, every whole `percent` from 0
  to 100, and each of the statuses `open`, `paid` and `cancelled`. The bounds on the total and
  the percent come from the rule's `Assumes:` lines and the `money` type; the service reads both
  through pickle's runtime decoders, which admit nothing else, and calls the function only when
  the `Assumes:` lines hold.
- **Not checked**: termination (the function has no loop or call, but the claim does not cover
  it); inputs outside the domain above, which the service never passes; the rule's companion
  rules (`discount-takes-percent-off`, `paid-cart-keeps-total`), which pickle checks by testing
  only.
- **Native-run check** (`difftest/`, `run.sh`): 93 of 93 inputs agreed with the unchanged
  function run by Node 22.23.5 (45 boundary and scenario cases, 40 random inputs within `pre`,
  8 outside it); none failed to run. Observable native faults: thrown exceptions and results that
  are not safe integers.
- **Approximations**: none. `Number.isNaN` is false on every admitted input, and the double
  arithmetic of `total * (100 - percent)` and `Math.floor(x / 100)` is exact there, so integer
  arithmetic with Euclidean division matches it (`LEDGER.md`).

## Evidence

`Verify.lean`, theorem `applyCoupon_ok : Holds spec prog`, proved by weakest preconditions: one
contract for `applyCoupon` (it returns a value from 0 to its first argument, when that is 0 or more,
and writes no global), its body closed by `wp_vc` and `omega` with the discounted total generalized
to an unknown, since only its comparisons with 0 and the cart's total matter. `breeze_check.py`:
`PASS applyCoupon_ok (wp proof)`, in 21 seconds; its audit admits no axiom beyond `propext`,
`Classical.choice` and `Quot.sound`. Freeze hash
`cffd27e1f802d42889f0d33d1c852e4a587c9dca6a0a61a9a72382547701f5b1`, taken after the spec checks and
the native-run check and before the first proof attempt; it did not change. Six Lean compiles in
all (budget 25), the checker's included.

## Trust

| what | basis |
|---|---|
| the encoding | agent-written; correspondence, restrictions and informal-spec mapping in `LEDGER.md` |
| Lean statement and proof | `breeze_check.py` at code-proof `cfc4616`, Lean `v4.35.0` |
| source revision | pickle `1e9e7af`, a release build of `examples/pilot` from its committed cache; `apply-coupon.ts` SHA-256 `c139ad5d…26cb8d3` |
| the domain | pickle's runtime decoders (`readMoney`, `readInt`, `readEnum`) and the route's check of the `Assumes:` lines; checked by pickle's own tests, not by this proof |
