Feature: Which unit a failure belongs to
  After each round, the gates have checked the built app: the type check and the lints, each
  rule's property check, and each feature's scenarios. Every failure goes back to the one unit that
  must change to fix it: the logic of an operation or a function, or the step definitions of a
  feature. A failure in a file a template wrote, or a harness that could not report, is pickle's
  own fault, so it is internal and never goes to the model.

  A scenario that runs and fails could be the logic's fault or the steps'. It goes to the logic
  first. Each failing scenario is blamed by its key, and the blame remembers which party last went
  back to the model for that key, so when the logic was corrected once and the scenario still
  fails, the steps are asked next.

  Runs, units, trees, features, blame and attributions are written as JSON. A logic unit is named
  by its operation or function, a steps unit by its feature file. The app file of a logic unit is
  the logic file named for it, such as src/logic/apply-coupon.ts for applyCoupon; of a steps unit,
  the steps file for its feature, such as test/steps/coupons.steps.ts for features/coupons.feature;
  and of a feature file, the file under features/, such as features/coupons.feature for
  coupons.feature. Unless a scenario says otherwise, the logic units are applyCoupon and score, the
  steps unit is features/coupons.feature, the blame is empty, and the shape, the feature files and
  the rule trees are these: the rule coupon-caps is about applyCoupon, and its scenarios are on
  lines 7 and 12 of features/coupons.feature; the scenario on line 20 is in no rule.

  Background:
    Given this shape:
      """
      {
        "entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}],
        "machines": [],
        "operations": [
          {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "percent", "type": {"kind": "scalar", "scalar": "int"}}], "changes": ["total"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}
        ],
        "functions": [
          {"kind": "function", "name": "score", "params": [{"name": "hitCount", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}
        ],
        "types": []
      }
      """
    And these feature files:
      """
      [
        {
          "file": "features/coupons.feature", "name": "Coupons", "source": "", "background": [],
          "scenarios": [{"name": "a loose scenario", "line": 20, "steps": [], "examples": []}],
          "rules": [
            {
              "id": "coupon-caps", "text": "A coupon takes at most the total", "assumes": [], "level": "standard",
              "feature": "features/coupons.feature", "location": {"file": "features/coupons.feature", "line": 5},
              "scenarios": [{"name": "a big coupon", "line": 7, "steps": [], "examples": []}, {"name": "a small coupon", "line": 12, "steps": [], "examples": []}]
            }
          ]
        }
      ]
      """
    And these rule trees:
      """
      [{"rule": "coupon-caps", "operation": "applyCoupon", "assumes": []}]
      """

  @id:failures-of-findings
  Rule: A finding of the type check or a lint in the app file of a logic unit belongs to that unit, and one in the app file of a steps unit belongs to that unit, each as "line ", the finding's line, ": " and its message; any other finding is internal, as its file, ":", its line, ": " and its message

    Scenario: findings in a logic file, a steps file and a template's file
      When this gate run is attributed:
        """
        {
          "diagnostics": [
            {"file": "src/logic/apply-coupon.ts", "line": 4, "message": "Type 'string' is not assignable to type 'number'."},
            {"file": "test/steps/coupons.steps.ts", "line": 9, "message": "'world' is declared but its value is never read."},
            {"file": "src/http/codec.ts", "line": 30, "message": "Cannot find name 'Cart'."}
          ],
          "properties": [], "scenarios": [], "harness": []
        }
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["line 4: Type 'string' is not assignable to type 'number'."]}],
          "steps": [{"unit": "features/coupons.feature", "failures": ["line 9: 'world' is declared but its value is never read."]}],
          "internal": ["src/http/codec.ts:30: Cannot find name 'Cart'."],
          "counterexamples": [],
          "blamed": []
        }
        """

    Scenario: findings in the files of units that are not being written are internal
      When this gate run is attributed, with the logic units applyCoupon only and no steps units:
        """
        {"diagnostics": [
          {"file": "src/logic/score.ts", "line": 2, "message": "Unexpected any."},
          {"file": "test/steps/coupons.steps.ts", "line": 5, "message": "'world' is declared but its value is never read."}
        ], "properties": [], "scenarios": [], "harness": []}
        """
      Then the attribution is:
        """
        {"logic": [], "steps": [], "internal": ["src/logic/score.ts:2: Unexpected any.", "test/steps/coupons.steps.ts:5: 'world' is declared but its value is never read."], "counterexamples": [], "blamed": []}
        """

  @id:failures-of-properties
  Rule: A property check that did not pass belongs to the logic of the operation its rule's tree names, or to the check's own operation when no tree is about its rule; when it errored and has no counterexample, it is "The check of rule ", the rule, " could not run: ", its message or "unknown error" when it has none, and a full stop; otherwise it is "Rule ", the rule, " fails for input ", its counterexample as canonical JSON or null when it has none, ": ", its message or "the property does not hold" when it has none, and a full stop; when a tree is about the rule, either goes on with " The rule, as checked: " and the tree as checked among the trees, restated; and each counterexample is kept for its rule, a later one for the same rule taking the place of the earlier

    Scenario: a property that fails for an input
      When this gate run is attributed:
        """
        {"diagnostics": [], "scenarios": [], "harness": [], "properties": [
          {"rule": "coupon-caps", "operation": "applyCoupon", "status": "failed", "runs": 12, "counterexample": {"percent": 120, "cart": {"total": 5}}, "message": "the discount 6 is more than the total 5"}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["Rule coupon-caps fails for input {\"cart\":{\"total\":5},\"percent\":120}: the discount 6 is more than the total 5. The rule, as checked: For any call to apply coupon, the rule's scenarios must pass."]}],
          "steps": [], "internal": [],
          "counterexamples": [{"rule": "coupon-caps", "example": {"percent": 120, "cart": {"total": 5}}}],
          "blamed": []
        }
        """

    Scenario: a check that could not run, of a rule no tree is about
      When this gate run is attributed:
        """
        {"diagnostics": [], "scenarios": [], "harness": [], "properties": [
          {"rule": "score-counts", "operation": "score", "status": "errored", "runs": 0, "message": "score is not a function"},
          {"rule": "score-floor", "operation": "score", "status": "errored", "runs": 0}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "score", "failures": ["The check of rule score-counts could not run: score is not a function.", "The check of rule score-floor could not run: unknown error."]}],
          "steps": [], "internal": [], "counterexamples": [], "blamed": []
        }
        """

    Scenario: a failed check with no counterexample or message, and an errored one with a counterexample
      When this gate run is attributed:
        """
        {"diagnostics": [], "scenarios": [], "harness": [], "properties": [
          {"rule": "score-counts", "operation": "score", "status": "failed", "runs": 200},
          {"rule": "score-counts", "operation": "score", "status": "errored", "runs": 3, "counterexample": [1, 2]},
          {"rule": "score-counts", "operation": "score", "status": "failed", "runs": 4, "counterexample": "x"},
          {"rule": "score-floor", "operation": "score", "status": "passed", "runs": 200}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "score", "failures": [
            "Rule score-counts fails for input null: the property does not hold.",
            "Rule score-counts fails for input [1,2]: the property does not hold.",
            "Rule score-counts fails for input \"x\": the property does not hold."
          ]}],
          "steps": [], "internal": [],
          "counterexamples": [{"rule": "score-counts", "example": "x"}],
          "blamed": []
        }
        """

  @id:failures-of-scenarios
  Rule: A scenario that did not pass is described as "Scenario ", its name in double quotes, then, when it has a failed step, " at step ", the step's keyword, a space and its text in double quotes, and " (line ", the step's line and ")", then ": ", its status, ". " and its message, with any white space at the end left off; it belongs to the steps unit whose feature file's app file is exactly the scenario's feature, or to the scenario's feature as written when there is no such unit, unless it failed and its rule has a tree; then its key is the slug of that feature file, ":" and the scenario's line, and when the blame gives that key to logic it belongs to the steps unit, followed by " The service's logic was already corrected once for this scenario, so check that the steps follow the feature and the public surface exactly.", and is blamed on the steps; otherwise it belongs to the logic of the operation or function the tree names, whatever the shape holds, followed by " (rule ", the rule's id, ": ", the rule's text and ")", and is blamed on that logic; every run that fails is blamed, in order, even a run of a scenario already blamed

    Scenario: a scenario of a rule fails, and goes to the logic
      When this gate run is attributed:
        """
        {"diagnostics": [], "properties": [], "harness": [], "scenarios": [
          {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "failed", "step": {"keyword": "Then", "text": "the discount is 5", "line": 9}, "message": "expected 5, got 6"}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["Scenario \"a big coupon\" at step \"Then the discount is 5\" (line 9): failed. expected 5, got 6 (rule coupon-caps: A coupon takes at most the total)"]}],
          "steps": [], "internal": [], "counterexamples": [],
          "blamed": [{"key": "coupons:7", "party": "logic", "unit": "applyCoupon"}]
        }
        """

    Scenario: the logic was already corrected once for the scenario, so it goes to the steps
      When this gate run is attributed, with the blame [{"key": "coupons:7", "party": "logic"}]:
        """
        {"diagnostics": [], "properties": [], "harness": [], "scenarios": [
          {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "failed", "message": "expected 5, got 6\n"}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [],
          "steps": [{"unit": "features/coupons.feature", "failures": ["Scenario \"a big coupon\": failed. expected 5, got 6 The service's logic was already corrected once for this scenario, so check that the steps follow the feature and the public surface exactly."]}],
          "internal": [], "counterexamples": [],
          "blamed": [{"key": "coupons:7", "party": "steps", "unit": "features/coupons.feature"}]
        }
        """

    Scenario: a blame on the steps sends the scenario to the logic again
      When this gate run is attributed, with the blame [{"key": "coupons:12", "party": "steps"}]:
        """
        {"diagnostics": [], "properties": [], "harness": [], "scenarios": [
          {"feature": "features/coupons.feature", "scenario": "a small coupon", "line": 12, "status": "failed"}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["Scenario \"a small coupon\": failed. (rule coupon-caps: A coupon takes at most the total)"]}],
          "steps": [], "internal": [], "counterexamples": [],
          "blamed": [{"key": "coupons:12", "party": "logic", "unit": "applyCoupon"}]
        }
        """

    Scenario: scenarios that could not run, or are in no rule, go to the steps
      When this gate run is attributed:
        """
        {"diagnostics": [], "properties": [], "harness": [], "scenarios": [
          {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "undefined", "step": {"keyword": "Given", "text": "a cart of 5", "line": 8}, "message": "no step matches"},
          {"feature": "features/coupons.feature", "scenario": "a loose scenario", "line": 20, "status": "failed", "message": "expected true"},
          {"feature": "features/coupons.feature", "scenario": "a small coupon", "line": 12, "status": "passed"},
          {"feature": "features/coupons.feature", "scenario": "a small coupon", "line": 12, "status": "errored", "message": "  "}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [],
          "steps": [{"unit": "features/coupons.feature", "failures": [
            "Scenario \"a big coupon\" at step \"Given a cart of 5\" (line 8): undefined. no step matches",
            "Scenario \"a loose scenario\": failed. expected true",
            "Scenario \"a small coupon\": errored."
          ]}],
          "internal": [], "counterexamples": [], "blamed": []
        }
        """

    Scenario: each failing run is blamed, whatever the rule's tree names
      When this gate run is attributed, with the rule trees [{"rule": "coupon-caps", "operation": "score", "assumes": []}]:
        """
        {"diagnostics": [], "properties": [], "harness": [], "scenarios": [
          {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "example": 9, "status": "failed"},
          {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "example": 10, "status": "failed"}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "score", "failures": [
            "Scenario \"a big coupon\": failed. (rule coupon-caps: A coupon takes at most the total)",
            "Scenario \"a big coupon\": failed. (rule coupon-caps: A coupon takes at most the total)"
          ]}],
          "steps": [], "internal": [], "counterexamples": [],
          "blamed": [{"key": "coupons:7", "party": "logic", "unit": "score"}, {"key": "coupons:7", "party": "logic", "unit": "score"}]
        }
        """

    Scenario: a steps unit is found by its app files, and keeps its own name
      When this gate run is attributed, with the steps unit coupons.feature:
        """
        {"properties": [], "harness": [],
         "diagnostics": [{"file": "test/steps/coupons.steps.ts", "line": 3, "message": "Cannot find name 'cart'."}],
         "scenarios": [
          {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "failed"},
          {"feature": "features/carts.feature", "scenario": "a lost cart", "line": 3, "status": "failed"},
          {"feature": "features/coupons.feature", "scenario": "a small coupon", "line": 12, "status": "undefined"}
        ]}
        """
      Then the attribution is:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["Scenario \"a big coupon\": failed. (rule coupon-caps: A coupon takes at most the total)"]}],
          "steps": [
            {"unit": "coupons.feature", "failures": ["line 3: Cannot find name 'cart'.", "Scenario \"a small coupon\": undefined."]},
            {"unit": "features/carts.feature", "failures": ["Scenario \"a lost cart\": failed."]}
          ],
          "internal": [], "counterexamples": [],
          "blamed": [{"key": "coupons:7", "party": "logic", "unit": "applyCoupon"}]
        }
        """

  @id:attribution-order
  Rule: Internal failures start with the harness's, in order; each unit's failures are in the order they were found, the findings first, then the property checks, then the scenarios, each in the order given; and the units are in the order of their first failure

    Scenario: failures of every kind, in the order they were found
      When this gate run is attributed:
        """
        {
          "harness": ["Scenarios: the runner printed nothing"],
          "diagnostics": [
            {"file": "src/logic/score.ts", "line": 1, "message": "first"},
            {"file": "src/main.ts", "line": 2, "message": "second"}
          ],
          "properties": [{"rule": "coupon-caps", "operation": "applyCoupon", "status": "errored", "runs": 0, "message": "third"}],
          "scenarios": [
            {"feature": "features/coupons.feature", "scenario": "a loose scenario", "line": 20, "status": "failed", "message": "fourth"},
            {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "failed", "message": "fifth"}
          ]
        }
        """
      Then the attribution is:
        """
        {
          "logic": [
            {"unit": "score", "failures": ["line 1: first"]},
            {"unit": "applyCoupon", "failures": [
              "The check of rule coupon-caps could not run: third. The rule, as checked: For any call to apply coupon, the rule's scenarios must pass.",
              "Scenario \"a big coupon\": failed. fifth (rule coupon-caps: A coupon takes at most the total)"
            ]}
          ],
          "steps": [{"unit": "features/coupons.feature", "failures": ["Scenario \"a loose scenario\": failed. fourth"]}],
          "internal": ["Scenarios: the runner printed nothing", "src/main.ts:2: second"],
          "counterexamples": [],
          "blamed": [{"key": "coupons:7", "party": "logic", "unit": "applyCoupon"}]
        }
        """

  @id:missing-units
  Rule: A unit that was not written fails: its failures start with "nothing was generated: " and its error, or "no answer" when it has none, before any it had, and a unit that had none is added after the others; units that were written keep their failures, and the internal failures, counterexamples and blame are kept

    Scenario: a logic unit and a steps unit the model wrote nothing for
      When the units that were not written are added to this attribution:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["line 4: broken"]}],
          "steps": [],
          "internal": ["src/main.ts:1: x"],
          "counterexamples": [{"rule": "coupon-caps", "example": 3}],
          "blamed": [{"key": "coupons:7", "party": "logic", "unit": "applyCoupon"}]
        }
        """
      And the logic units are [{"unit": "score", "written": false, "error": "the model is not reachable"}, {"unit": "applyCoupon", "written": false}, {"unit": "total", "written": true}]
      And the steps units are [{"unit": "features/coupons.feature", "written": false, "error": "no json block"}]
      Then the attribution is:
        """
        {
          "logic": [
            {"unit": "applyCoupon", "failures": ["nothing was generated: no answer", "line 4: broken"]},
            {"unit": "score", "failures": ["nothing was generated: the model is not reachable"]}
          ],
          "steps": [{"unit": "features/coupons.feature", "failures": ["nothing was generated: no json block"]}],
          "internal": ["src/main.ts:1: x"],
          "counterexamples": [{"rule": "coupon-caps", "example": 3}],
          "blamed": [{"key": "coupons:7", "party": "logic", "unit": "applyCoupon"}]
        }
        """

    Scenario: every unit was written
      When the units that were not written are added to this attribution:
        """
        {"logic": [{"unit": "score", "failures": ["line 1: x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}
        """
      And the logic units are [{"unit": "score", "written": true}]
      And the steps units are []
      Then the attribution is:
        """
        {"logic": [{"unit": "score", "failures": ["line 1: x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}
        """

  @id:failure-lines
  Rule: A build's failure lines are each internal failure after "compiler: ", then each logic unit's failures after "logic ", the unit and ": ", then each steps unit's failures after "steps ", the unit and ": ", in order

    Scenario: failures of every party
      When this attribution is put in failure lines:
        """
        {
          "logic": [{"unit": "applyCoupon", "failures": ["a", "b"]}, {"unit": "score", "failures": ["c"]}],
          "steps": [{"unit": "features/coupons.feature", "failures": ["d"]}],
          "internal": ["e"],
          "counterexamples": [], "blamed": []
        }
        """
      Then the failure lines are ["compiler: e", "logic applyCoupon: a", "logic applyCoupon: b", "logic score: c", "steps features/coupons.feature: d"]

    Scenario: nothing failed
      When this attribution is put in failure lines:
        """
        {"logic": [], "steps": [], "internal": [], "counterexamples": [], "blamed": []}
        """
      Then the failure lines are []
