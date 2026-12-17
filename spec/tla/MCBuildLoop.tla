---------------------------- MODULE MCBuildLoop ----------------------------
(* The model TLC checks: three functions, each with one scenario, in two features. *)
EXTENDS BuildLoop, TLC

CONSTANTS a, b, c, x, y, sa, sb, sc

MCScenFn == (sa :> a) @@ (sb :> b) @@ (sc :> c)
MCScenFeat == (sa :> x) @@ (sb :> x) @@ (sc :> y)
=============================================================================
