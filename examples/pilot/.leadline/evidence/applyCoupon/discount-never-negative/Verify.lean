/-
Breeze run for `applyCoupon` in the pickle pilot's
`.pickle/build/app/src/logic/apply-coupon.ts` (copied unchanged as
`apply-coupon.ts`), against the rule "A discount never makes the cart total
negative and never raises it" (pattern: bounds).
-/
import LHL.Notation
import LHL.WfCheck
import LHL.WP.WPHelpers
import LHL.WP.WPSoundAndComplete
import LHL.Interp.Entry

namespace Pickle.Pilot.ApplyCoupon

open LHL LHL.WP LHL.Interp

/-! ## Encoding

The input record `{ cart: { total, status }, percent }` becomes three
arguments.  `total` and `percent` are whole numbers (money in cents, and an
`int`), so each is an integer.  `status` is the union
`'open' | 'paid' | 'cancelled'`, encoded as the tags 0, 1 and 2.  The returned
record `{ total }` becomes the returned integer.

`Number.isNaN(raw)` is false for every `int` the service admits, so `percent`
is `Math.min(100, Math.max(0, raw))`; each `Math.max` and `Math.min` of two
integers is a branch.  `Math.floor(x / 100)` of the integer `x` is Euclidean
division by 100, exact on the admitted inputs (`LEDGER.md`).

The source has no entry point here, so the harness `main` calls
`applyCoupon` on the input globals and stores the new total in `r`. -/

def applyCoupon : Proc where
  params := ["total", "status", "raw"]
  locals := ["percent", "discounted", "result"]
  body :=
    WHEN (V "status" ==? 1) (RETURN (V "total")) ;;
    WHEN (!? (V "total" >? 0)) (RETURN (V "total")) ;;
    "percent" ::= V "raw" ;;
    WHEN (V "percent" <? 0) ("percent" ::= 0) ;;
    WHEN (V "percent" >? 100) ("percent" ::= 100) ;;
    "discounted" ::= (V "total" * (100 - V "percent")) / 100 ;;
    "result" ::= V "discounted" ;;
    WHEN (V "result" <? 0) ("result" ::= 0) ;;
    WHEN (V "result" >? V "total") ("result" ::= V "total") ;;
    RETURN (V "result")

def main : Proc where
  params := []
  locals := ["t"]
  body :=
    "t" ::= CALL "applyCoupon" [G "total", G "status", G "percent"] ;;
    G "r" ::= V "t"

def prog : Program where
  ints := ["total", "status", "percent", "r"]
  arrays := []
  procs := [("main", main), ("applyCoupon", applyCoupon)]
  main := "main"

example : checkProgram prog = true := by decide

/-! ## Specification

Rule: "A discount never makes the cart total negative and never raises it".
`Assumes: the cart total is zero or greater`.
`Assumes: the percent is from 0 to 100`.

`pre`: the two `Assumes:` lines; the `money` type's limit on the total
(`MONEY_LIMIT`, 9 999 999 999 999 cents); and the status is one of the
three tags.  `post`: the new total `r` is 0 or more ("never makes the cart
total negative") and at most the cart's total ("never raises it"). -/

def spec : Spec where
  pre := fun σ =>
    0 ≤ σ.gv "total" ∧ σ.gv "total" ≤ 9999999999999 ∧
    0 ≤ σ.gv "percent" ∧ σ.gv "percent" ≤ 100 ∧
    0 ≤ σ.gv "status" ∧ σ.gv "status" ≤ 2
  post := fun σ e => 0 ≤ e.state.gv "r" ∧ e.state.gv "r" ≤ σ.gv "total"

/-! ## Checks against the tests

The interpreter runs the encoding on the operation's four scenarios (money in
cents, status `open` = 0 and `paid` = 1).  For this rule's scenario, a full
discount of a 50.00 cart, `post` accepts the expected 0.00 and rejects a
negative total and a raised one. -/

def input (total status percent : Int) : State :=
  mkEntry prog (vals [("total", total), ("status", status), ("percent", percent)]) (arrs [])

/-- `r` after running `main`, or `none` on a fault. -/
def result (total status percent : Int) : Option Int :=
  match runMain prog 100 (input total status percent) [] with
  | .done (.ok e, _) => some (e.state.gv "r")
  | _ => none

example : result 5000 0 100 = some 0 := by decide
example : result 8000 0 10 = some 7200 := by decide
example : result 99 0 50 = some 49 := by decide
example : result 2000 1 10 = some 2000 := by decide
example : spec.post (input 5000 0 100) (.ok ((input 5000 0 100).updGVar "r" 0)) := by
  simp only [spec]; decide
example : ¬ spec.post (input 5000 0 100) (.ok ((input 5000 0 100).updGVar "r" (-1))) := by
  simp only [spec]; decide
example : ¬ spec.post (input 5000 0 100) (.ok ((input 5000 0 100).updGVar "r" 5001)) := by
  simp only [spec]; decide

/-! ## Proof -/

/-- `applyCoupon` returns a total from 0 to its first argument, when that is 0
or more, and leaves the globals unchanged. -/
def applyCouponSpec : Contract :=
  .returning (fun i => 0 ≤ i.2.headD 0) fun i v γ' =>
    γ' = i.1 ∧ 0 ≤ v ∧ v ≤ i.2.headD 0

def specs : List (PName × Contract) := [("applyCoupon", applyCouponSpec)]

theorem body_applyCoupon :
    ProcWp (specContracts prog.table specs) applyCouponSpec prog.table "applyCoupon" := by
  refine ⟨applyCoupon, rfl, fun ⟨γ, vs⟩ hlen hpre => ?_⟩
  match vs, hlen with
  | [total, status, raw], _ =>
    simp only [applyCoupon, applyCouponSpec]
    have h0 : 0 ≤ total := hpre
    wp_vc
    -- The discounted total is compared with 0 and the cart's total, never used otherwise.
    generalize total * (100 - raw) / 100 = d
    omega

theorem bodies (p : PName) (s : Contract) (hs : specOf specs p = some s) :
    ProcWp (specContracts prog.table specs) s prog.table p := by
  simp only [specs, specOf] at hs
  split at hs
  · cases hs; subst_vars; exact body_applyCoupon
  · cases hs

/-! ## The theorem -/

theorem applyCoupon_ok : Holds spec prog := by
  refine holds_of_specs (specs := specs) bodies ⟨_, rfl, fun σ₀ _ hpre => ?_⟩
  simp only [spec] at hpre
  simp only [main]
  wp_call
  case pre => wp_eval at hpre ⊢; omega
  case post =>
    intro v γ' ⟨hγ, hv0, hvt⟩
    wp_steps
    simp only [spec]
    wp_eval at hγ hv0 hvt ⊢
    subst hγ
    omega

end Pickle.Pilot.ApplyCoupon
