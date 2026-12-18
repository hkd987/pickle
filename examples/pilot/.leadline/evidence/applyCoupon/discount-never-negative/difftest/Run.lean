/-
The native-run check's encoding side for `applyCoupon`: `prog` and `spec`
repeated from `../Verify.lean`, run over `cases.txt` (the file named by
`DIFFTEST_CASES`) with the compiled interpreter. Not the checked file: `#eval`
is allowed here.
-/
import LHL.Notation
import LHL.WfCheck
import LHL.Interp.Program
import LHL.Interp.Entry

namespace Pickle.Pilot.ApplyCoupon

open LHL LHL.Interp

/-! ## Encoding (as in `../Verify.lean`) -/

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

/-! ## Specification (as in `../Verify.lean`) -/

def spec : Spec where
  pre := fun σ =>
    0 ≤ σ.gv "total" ∧ σ.gv "total" ≤ 9999999999999 ∧
    0 ≤ σ.gv "percent" ∧ σ.gv "percent" ≤ 100 ∧
    0 ≤ σ.gv "status" ∧ σ.gv "status" ≤ 2
  post := fun σ e => 0 ≤ e.state.gv "r" ∧ e.state.gv "r" ≤ σ.gv "total"

instance (σ : State) : Decidable (spec.pre σ) := by unfold spec; exact inferInstance
instance (σ : State) (e : Exit) : Decidable (spec.post σ e) := by
  unfold spec; exact inferInstance

/-- One case: the cart's total, its status tag and the percent. -/
def runCase (line : String) (xs : List Int) : String :=
  match xs with
  | [total, status, percent] =>
    let gvals : List (GVar × Int) := [("total", total), ("status", status), ("percent", percent)]
    let contents : List (GAVar × Array Int) := []
    let σ := (entryState prog gvals contents).toState
    match prog.exec 1000 gvals contents with
    | .done (.ok e, _) =>
        let e := e.toExit
        let sp := if decide (spec.pre σ) then
            (if decide (spec.post σ e) then "pre, post hold" else "post FAILS")
          else "pre fails"
        s!"[{line}] => {e.state.gv "r"} | spec: {sp}"
    | .done (.error _, _) => s!"[{line}] => FAULT | spec: no final state"
    | _ => s!"[{line}] => NOFUEL | spec: no final state"
  | _ => s!"[{line}] => BADCASE | spec: no final state"

def runAll : IO Unit := do
  let path ← IO.getEnv "DIFFTEST_CASES"
  let s ← IO.FS.readFile (path.getD "cases.txt")
  for l in (s.splitOn "\n").dropLast do
    unless l.startsWith "#" do
      IO.println (runCase l ((l.splitOn " ").filterMap String.toInt?))

#eval runAll

end Pickle.Pilot.ApplyCoupon
