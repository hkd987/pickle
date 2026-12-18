---------------------------- MODULE BuildLoop ----------------------------
(***************************************************************************)
(* The dev build's gate loop, as gateLoop (spec/pickle/features/          *)
(* gate-loop.feature) runs it, with the decisions it asks pickle's own    *)
(* functions for:                                                          *)
(* attribute (spec/pickle/features/gate-attribution.feature), and waitsFor *)
(* and blameAfter (repair-rounds.feature).                                 *)
(*                                                                         *)
(* Each function's body, written by the model, is right or wrong, and so   *)
(* is each feature's step definitions. Each round the gates run: a wrong   *)
(* body fails the property of its rule, when the rule has a property that  *)
(* can see it, or else a scenario about it; wrong steps fail a scenario of *)
(* their feature. No gate fails what is right. The loop sends each failure *)
(* to the unit that must change, the model rewrites those units, and the   *)
(* rewrite may or may not be right.                                        *)
(*                                                                         *)
(* A scenario that runs and fails could be the logic's fault or the        *)
(* steps': it goes to the logic, unless the logic was the last to go back  *)
(* to the model for it, and then to the steps.                             *)
(* A failing function that uses another failing function waits for it,    *)
(* unless that one can reach it back.                                      *)
(*                                                                         *)
(* TLC checks every use graph on the functions, every choice of rules with *)
(* properties, every first draft and every gate outcome the rules allow.   *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Fns,        \* the library's functions
  Feats,      \* its features
  Scens,      \* its scenarios
  ScenFn,     \* [Scens -> Fns]: the function a scenario's rule is about
  ScenFeat,   \* [Scens -> Feats]: the feature a scenario is in
  Retries,    \* build.repairRetries: rounds after the first
  Perfect     \* TRUE: every rewrite is right

VARIABLES
  uses,       \* [Fns -> SUBSET Fns]: the functions each function calls
  hasProp,    \* the functions with a rule whose property can see a wrong body
  ok,         \* [Fns -> BOOLEAN]: the body is right
  stepsOk,    \* [Feats -> BOOLEAN]: the step definitions are right
  round,      \* rounds run so far
  phase,      \* "gates" or "done"
  result,     \* "pass", "fail" or "none"
  blame,      \* [Scens -> {"none", "logic", "steps"}]: the party last sent back for the scenario
  pending,    \* ghost: the scenario was blamed on its logic, which has not gone back since
  dishonest,  \* ghost: steps were told "the logic was already corrected" when it was not
  wasted      \* ghost: a round that failed sent nothing back to the model

vars == <<uses, hasProp, ok, stepsOk, round, phase, result, blame, pending, dishonest, wasted>>

(* The functions reachable from the set from, following uses into set via. *)
ReachVia(from, via) ==
  LET R[n \in 0..Cardinality(Fns)] ==
        IF n = 0 THEN from ELSE R[n - 1] \cup UNION {uses[g] \cap via : g \in R[n - 1]}
  IN R[Cardinality(Fns)]

(* A function behaves when it and everything it reaches is right. *)
Behaves(f) == \A g \in ReachVia({f}, Fns) : ok[g]

(* waitsFor: the failing functions f uses that cannot reach back to f. *)
Waits(f, failing) == {g \in uses[f] \cap failing : f \notin ReachVia({g}, Fns)}

ScensOf(f) == {s \in Scens : ScenFn[s] = f}
ScensIn(x) == {s \in Scens : ScenFeat[s] = x}

(* The outcomes of the gates that the rules allow, as <<propFail, scenFailed, scenErrored>>:  *)
(* the functions whose property fails, and the scenarios that fail and that cannot run.        *)
(* No gate fails what is right. A wrong body is seen by its own property when its rule has   *)
(* one that can see it, or else by a scenario about it; wrong steps by one of their scenarios. *)
Outcomes ==
  LET bad == {f \in Fns : ~Behaves(f)}
      wrongSteps == {x \in Feats : ~stepsOk[x]}
      mustProp == {f \in hasProp : ~ok[f]}
      canFail == {s \in Scens : ScenFn[s] \in bad \/ ScenFeat[s] \in wrongSteps}
      canErr == {s \in Scens : ScenFeat[s] \in wrongSteps}
      candidates == {<<mustProp \cup extra, failed, errored>> :
                       extra \in SUBSET ((hasProp \cap bad) \ mustProp),
                       failed \in SUBSET canFail,
                       errored \in SUBSET canErr}
  IN {o \in candidates :
        /\ o[2] \cap o[3] = {}
        /\ \A f \in Fns \ hasProp : ~ok[f] => ScensOf(f) \cap o[2] # {}
        /\ \A x \in wrongSteps : ScensIn(x) \cap (o[2] \cup o[3]) # {}}

Init ==
  /\ uses \in [Fns -> SUBSET Fns]
  /\ \A f \in Fns : f \notin uses[f]
  /\ hasProp \in SUBSET Fns
  /\ ok \in [Fns -> BOOLEAN]
  /\ stepsOk \in [Feats -> BOOLEAN]
  /\ round = 0
  /\ phase = "gates"
  /\ result = "none"
  /\ blame = [s \in Scens |-> "none"]
  /\ pending = [s \in Scens |-> FALSE]
  /\ dishonest = FALSE
  /\ wasted = FALSE

(* One round: run the gates, send each failure to a unit, stop or send the failing units back. *)
Round ==
  /\ phase = "gates"
  /\ \E o \in Outcomes :
     LET propFail == o[1]
         scenFailed == o[2]
         scenErrored == o[3]
     IN
     \* attribute: a failed scenario goes to the steps when its logic went back last.
     /\ LET toLogic == {s \in scenFailed : blame[s] # "logic"}
            toSteps == (scenFailed \ toLogic) \cup scenErrored
            failing == propFail \cup {ScenFn[s] : s \in toLogic}
            stepsFailing == {ScenFeat[s] : s \in toSteps}
            told == scenFailed \ toLogic
        IN
        /\ dishonest' = (dishonest \/ \E s \in told : pending[s])
        /\ IF failing = {} /\ stepsFailing = {}
           THEN /\ phase' = "done" /\ result' = "pass"
                /\ UNCHANGED <<ok, stepsOk, round, blame, pending, wasted>>
           ELSE IF round >= Retries
           THEN /\ phase' = "done" /\ result' = "fail"
                /\ UNCHANGED <<ok, stepsOk, round, blame, pending, wasted>>
           ELSE LET sent == {f \in failing : Waits(f, failing) = {}}
                IN
                /\ wasted' = (wasted \/ (sent = {} /\ stepsFailing = {}))
                \* blameAfter: remember only the parties that went back.
                /\ blame' = [s \in Scens |->
                               IF s \in told THEN "steps"
                               ELSE IF s \in toLogic /\ ScenFn[s] \in sent THEN "logic"
                               ELSE blame[s]]
                /\ pending' = [s \in Scens |->
                                 IF ScenFn[s] \in sent THEN FALSE
                                 ELSE IF s \in toLogic THEN TRUE
                                 ELSE pending[s]]
                /\ \E fixedFns \in SUBSET sent, fixedFeats \in SUBSET stepsFailing :
                     /\ Perfect => fixedFns = sent /\ fixedFeats = stepsFailing
                     /\ ok' = [f \in Fns |-> IF f \in sent THEN f \in fixedFns ELSE ok[f]]
                     /\ stepsOk' = [x \in Feats |-> IF x \in stepsFailing THEN x \in fixedFeats ELSE stepsOk[x]]
                /\ round' = round + 1
                /\ UNCHANGED <<phase, result>>
  /\ UNCHANGED <<uses, hasProp>>

Done == phase = "done" /\ UNCHANGED vars

Next == Round \/ Done

Spec == Init /\ [][Next]_vars /\ WF_vars(Round)

(***************************************************************************)
(* What must hold.                                                          *)
(***************************************************************************)

(* The loop stops within the repair budget. *)
Bounded == round <= Retries

(* A round that does not end the build sends something back to the model. *)
NoWastedRound == ~wasted

(* Steps are told the logic was already corrected only when it was. *)
HonestBlame == ~dishonest

(* A build that passes has every body and every step definition right. *)
SoundPass == (phase = "done" /\ result = "pass") => (\A f \in Fns : ok[f]) /\ (\A x \in Feats : stepsOk[x])

(* When every rewrite is right, the budget is enough. *)
PerfectPasses == (Perfect /\ phase = "done") => result = "pass"

(* Every build ends. *)
Terminates == <>(phase = "done")
=============================================================================
