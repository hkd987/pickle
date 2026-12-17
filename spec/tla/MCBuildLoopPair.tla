--------------------------- MODULE MCBuildLoopPair ---------------------------
(* A smaller model TLC checks in seconds: two functions, each with one scenario, in two features. *)
EXTENDS BuildLoop, TLC

CONSTANTS a, b, x, y, sa, sb

MCScenFn == (sa :> a) @@ (sb :> b)
MCScenFeat == (sa :> x) @@ (sb :> y)
=============================================================================
