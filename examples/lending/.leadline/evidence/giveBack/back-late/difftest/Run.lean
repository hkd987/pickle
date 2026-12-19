/-
The native-run check's encoding side for `giveBack`: `prog` and `spec`
repeated from `../Verify.lean`, run over `cases.txt` (the file named by
`DIFFTEST_CASES`) with the compiled interpreter. Not the checked file: `#eval`
is allowed here.
-/
import LHL.Notation
import LHL.WfCheck
import LHL.Interp.Program
import LHL.Interp.Entry

namespace Pickle.Lending.GiveBack

open LHL LHL.Interp

/-! ## Encoding (as in `../Verify.lean`) -/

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

/-! ## Specification (as in `../Verify.lean`) -/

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

instance (σ : State) : Decidable (spec.pre σ) := by unfold spec; exact inferInstance
instance (σ : State) (e : Exit) : Decidable (spec.post σ e) := by
  unfold spec; exact inferInstance

/-- One case: the loan's status tag, its days and the days kept. -/
def runCase (line : String) (xs : List Int) : String :=
  match xs with
  | [status, days, kept] =>
    let gvals : List (GVar × Int) := [("status", status), ("days", days), ("kept", kept)]
    let contents : List (GAVar × Array Int) := []
    let σ := (entryState prog gvals contents).toState
    match prog.exec 1000 gvals contents with
    | .done (.ok e, _) =>
        let e := e.toExit
        let sp := if decide (spec.pre σ) then
            (if decide (spec.post σ e) then "pre, post hold" else "post FAILS")
          else "pre fails"
        let res := if e.state.gv "refused" = 1 then "refused"
          else s!"{e.state.gv "newStatus"} {e.state.gv "lateFee"}"
        s!"[{line}] => {res} | spec: {sp}"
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

end Pickle.Lending.GiveBack
