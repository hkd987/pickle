/-
Breeze run for `giveBack` in pickle's lending example,
`.pickle/build/app/src/logic/give-back.ts` (copied unchanged as
`give-back.ts`), against the rule "Giving back a loan that is out, kept for
more days than the loan's days, makes it returned with a late fee of 0.50 for
each day kept past the loan's days" (pattern: total).
-/
import LHL.Notation
import LHL.WfCheck
import LHL.WP.WPHelpers
import LHL.WP.WPSoundAndComplete
import LHL.Interp.Entry

namespace Pickle.Lending.GiveBack

open LHL LHL.WP LHL.Interp

/-! ## Encoding

`giveBack` reads three fields of its input: the loan's `status`, the loan's
`days` and the request's `daysKept`.  They become the arguments `status`,
`days` and `kept`.  `status` is the union `'out' | 'returned'`, encoded as the
tags 0 and 1; `days` and `kept` are `int`s, so integers.

The function returns one of two records.  The refusal
`{ refused: 'alreadyReturned' }` sets the global `refused` to 1 and returns.
Otherwise `{ status, lateFee }` sets `refused` to 0, `newStatus` to the new
status's tag and `lateFee` to the fee in cents.

`Math.max(0, x)` of an integer is a branch.  `Math.round` of the whole number
`lateDays * 50` is that number, and the arithmetic is exact on the admitted
inputs (`LEDGER.md`).

The source has no entry point here, so the harness `main` calls `giveBack` on
the input globals. -/

def giveBack : Proc where
  params := ["status", "days", "kept"]
  locals := ["lateDays"]
  body :=
    WHEN (V "status" ==? 1) (G "refused" ::= 1 ;; RET) ;;
    "lateDays" ::= V "kept" - V "days" ;;
    WHEN (V "lateDays" <? 0) ("lateDays" ::= 0) ;;
    G "refused" ::= 0 ;;
    G "newStatus" ::= 1 ;;
    G "lateFee" ::= V "lateDays" * 50

def main : Proc where
  params := []
  locals := []
  body := CALL "giveBack" [G "status", G "days", G "kept"]

def prog : Program where
  ints := ["status", "days", "kept", "refused", "newStatus", "lateFee"]
  arrays := []
  procs := [("main", main), ("giveBack", giveBack)]
  main := "main"

example : checkProgram prog = true := by decide

/-! ## Specification

Rule: "Giving back a loan that is out, kept for more days than the loan's
days, makes it returned with a late fee of 0.50 for each day kept past the
loan's days".
`Assumes: the days kept is at least 0`.
`Assumes: the days kept is at most the loan's days plus 180,143,985,094,819`.

`pre`: the two `Assumes:` lines; the `int` type's limit on the loan's days and
the days kept (`INT_LIMIT`, 999 999 999 999 999); and the status is one of the
two tags.  `post`, pattern `total`: when the loan is out (tag 0) and the days
kept is more than the loan's days, `giveBack` does not refuse, the new status
is `returned` (tag 1), the late fee is 50 cents for each day past the loan's
days, and the fee fits the `lateFee` field, whose limit is
9 007 199 254 740 991 cents.  No fault is part of every `Holds`. -/

def spec : Spec where
  pre := fun σ =>
    0 ≤ σ.gv "status" ∧ σ.gv "status" ≤ 1 ∧
    -999999999999999 ≤ σ.gv "days" ∧ σ.gv "days" ≤ 999999999999999 ∧
    σ.gv "kept" ≤ 999999999999999 ∧
    0 ≤ σ.gv "kept" ∧ σ.gv "kept" ≤ σ.gv "days" + 180143985094819
  post := fun σ e =>
    σ.gv "status" = 0 → σ.gv "days" < σ.gv "kept" →
      e.state.gv "refused" = 0 ∧ e.state.gv "newStatus" = 1 ∧
      e.state.gv "lateFee" = 50 * (σ.gv "kept" - σ.gv "days") ∧
      e.state.gv "lateFee" ≤ 9007199254740991

/-! ## Checks against the tests

The interpreter runs the encoding on the operation's seven scenarios (status
`out` = 0 and `returned` = 1, fees in cents).  For this rule's scenario "one
day late", `post` accepts the expected result (returned, 0.50) and rejects a
fee a cent either side, a status left out, and a refusal. -/

def input (status days kept : Int) : State :=
  mkEntry prog (vals [("status", status), ("days", days), ("kept", kept)]) (arrs [])

/-- `(refused, newStatus, lateFee)` after running `main`, or `none` on a fault. -/
def result (status days kept : Int) : Option (Int × Int × Int) :=
  match runMain prog 100 (input status days kept) [] with
  | .done (.ok e, _) =>
      some (e.state.gv "refused", e.state.gv "newStatus", e.state.gv "lateFee")
  | _ => none

example : result 0 7 8 = some (0, 1, 50) := by decide
example : result 0 14 17 = some (0, 1, 150) := by decide
example : result 0 28 58 = some (0, 1, 1500) := by decide
example : result 0 7 6 = some (0, 1, 0) := by decide
example : result 0 7 7 = some (0, 1, 0) := by decide
example : result 0 1 0 = some (0, 1, 0) := by decide
example : (result 1 7 9).map (·.1) = some 1 := by decide

/-- The exit that leaves `refused`, `newStatus` and `lateFee` set in `σ`. -/
def leaves (σ : State) (refused newStatus lateFee : Int) : Exit :=
  .ok (((σ.updGVar "refused" refused).updGVar "newStatus" newStatus).updGVar "lateFee" lateFee)

example : spec.post (input 0 7 8) (leaves (input 0 7 8) 0 1 50) := by
  simp only [spec]; decide
example : ¬ spec.post (input 0 7 8) (leaves (input 0 7 8) 0 1 49) := by
  simp only [spec]; decide
example : ¬ spec.post (input 0 7 8) (leaves (input 0 7 8) 0 1 51) := by
  simp only [spec]; decide
example : ¬ spec.post (input 0 7 8) (leaves (input 0 7 8) 0 0 50) := by
  simp only [spec]; decide
example : ¬ spec.post (input 0 7 8) (leaves (input 0 7 8) 1 1 50) := by
  simp only [spec]; decide

/-! ## Proof -/

/-- `giveBack`, called on a loan that is out (tag 0) and kept for more days
than its days, does not refuse, gives the loan back and sets the fee to 50
cents for each day past them. -/
def giveBackSpec : Contract :=
  .void (fun _ => True) fun i γ' =>
    match i.2 with
    | [status, days, kept] =>
      status = 0 → days < kept →
        γ'.gv "refused" = 0 ∧ γ'.gv "newStatus" = 1 ∧ γ'.gv "lateFee" = (kept - days) * 50
    | _ => True

def specs : List (PName × Contract) := [("giveBack", giveBackSpec)]

theorem body_giveBack :
    ProcWp (specContracts prog.table specs) giveBackSpec prog.table "giveBack" := by
  refine ⟨giveBack, rfl, fun ⟨γ, vs⟩ hlen _ => ?_⟩
  match vs, hlen with
  | [status, days, kept], _ =>
    simp only [giveBack, giveBackSpec]
    wp_vc
    omega

theorem bodies (p : PName) (s : Contract) (hs : specOf specs p = some s) :
    ProcWp (specContracts prog.table specs) s prog.table p := by
  simp only [specs, specOf] at hs
  split at hs
  · cases hs; subst_vars; exact body_giveBack
  · cases hs

/-! ## The theorem -/

theorem giveBack_ok : Holds spec prog := by
  refine holds_of_specs (specs := specs) bodies ⟨_, rfl, fun σ₀ _ hpre => ?_⟩
  simp only [spec] at hpre
  simp only [main]
  wp_call
  all_goals first | trivial | skip
  case post =>
    intro γ' h
    simp only [spec]
    wp_eval at hpre h ⊢
    omega

end Pickle.Lending.GiveBack
