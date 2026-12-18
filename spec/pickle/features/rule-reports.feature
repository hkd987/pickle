Feature: What a build reports about its rules
  After a build, the report gives each rule its verdict, and says how pickle read it. Before any
  logic is written, the build stops on rules it could not read, on operations and functions that
  no rule is about, and on rules whose assumptions leave no input to check. The report also counts
  the lines of the built app that templates wrote and those the model wrote.

  Rules, trees, results, problems and files are written as JSON. A rule named by its id is the rule
  of that id in the feature files; a rule given by its id and a line is a rule of
  features/coupons.feature, located at that line. Unless a scenario says otherwise, the shape and the feature files
  are these: the operation applyCoupon and the function score; the rule coupon-caps, whose
  scenarios are on lines 7 and 12 of features/coupons.feature, with a scenario in no rule on line
  20; and the rule score-counts, at the proved level, whose scenario is on line 4 of
  features/scoring.feature.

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
        },
        {
          "file": "features/scoring.feature", "name": "Scoring", "source": "", "background": [], "scenarios": [],
          "rules": [
            {
              "id": "score-counts", "text": "A score counts the hits", "assumes": [], "level": "proved",
              "feature": "features/scoring.feature", "location": {"file": "features/scoring.feature", "line": 2},
              "scenarios": [{"name": "three hits", "line": 4, "steps": [], "examples": []}]
            }
          ]
        }
      ]
      """

  @id:rule-reports
  Rule: A build reports each of its rules, in order, with the rule's id, text and level; when it has a tree, the operation the tree names and the tree as checked among every rule's tree, restated; the first property check of the rule, when the gates ran and there is one; each scenario whose rule it is, in order, when the gates ran; and its verdict, which is not-built when the gates did not run or it has no tree, failed when its property check or any of its scenarios did not pass or the logic of its tree's operation still fails, and verified otherwise

    Scenario: the gates ran, one rule passed and one failed its property check
      When the build reports on these rules:
        """
        [
          {"rule": "coupon-caps", "tree": {"rule": "coupon-caps", "operation": "applyCoupon", "assumes": []}, "problems": [], "questions": []},
          {"rule": "score-counts", "tree": {"rule": "score-counts", "operation": "score", "assumes": []}, "problems": [], "questions": []}
        ]
        """
      And the gates found:
        """
        {
          "properties": [
            {"rule": "coupon-caps", "operation": "applyCoupon", "status": "passed", "runs": 200},
            {"rule": "score-counts", "operation": "score", "status": "failed", "runs": 9, "counterexample": 4, "message": "4 is not 3"},
            {"rule": "score-counts", "operation": "score", "status": "passed", "runs": 200}
          ],
          "scenarios": [
            {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "passed"},
            {"feature": "features/coupons.feature", "scenario": "a loose scenario", "line": 20, "status": "failed"},
            {"feature": "features/scoring.feature", "scenario": "three hits", "line": 4, "status": "passed"},
            {"feature": "features/coupons.feature", "scenario": "a small coupon", "line": 12, "status": "passed"}
          ],
          "failing": []
        }
        """
      Then the rule reports are:
        """
        [
          {
            "id": "coupon-caps", "text": "A coupon takes at most the total", "level": "standard", "operation": "applyCoupon",
            "restated": "For any call to apply coupon, the rule's scenarios must pass.",
            "property": {"rule": "coupon-caps", "operation": "applyCoupon", "status": "passed", "runs": 200},
            "scenarios": [
              {"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "passed"},
              {"feature": "features/coupons.feature", "scenario": "a small coupon", "line": 12, "status": "passed"}
            ],
            "verdict": "verified"
          },
          {
            "id": "score-counts", "text": "A score counts the hits", "level": "proved", "operation": "score",
            "restated": "For any call to score, the rule's scenarios must pass.",
            "property": {"rule": "score-counts", "operation": "score", "status": "failed", "runs": 9, "counterexample": 4, "message": "4 is not 3"},
            "scenarios": [{"feature": "features/scoring.feature", "scenario": "three hits", "line": 4, "status": "passed"}],
            "verdict": "failed"
          }
        ]
        """

    Scenario: a rule whose checks passed fails while its operation's logic still fails
      When the build reports on these rules:
        """
        [{"rule": "coupon-caps", "tree": {"rule": "coupon-caps", "operation": "applyCoupon", "assumes": []}, "problems": [], "questions": []}]
        """
      And the gates found:
        """
        {"properties": [], "scenarios": [{"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "passed"}], "failing": ["applyCoupon"]}
        """
      Then the rule reports are:
        """
        [{
          "id": "coupon-caps", "text": "A coupon takes at most the total", "level": "standard", "operation": "applyCoupon",
          "restated": "For any call to apply coupon, the rule's scenarios must pass.",
          "scenarios": [{"feature": "features/coupons.feature", "scenario": "a big coupon", "line": 7, "status": "passed"}],
          "verdict": "failed"
        }]
        """

    Scenario: a failed scenario fails its rule
      When the build reports on these rules:
        """
        [{"rule": "score-counts", "tree": {"rule": "score-counts", "operation": "score", "assumes": []}, "problems": [], "questions": []}]
        """
      And the gates found:
        """
        {"properties": [], "scenarios": [{"feature": "features/scoring.feature", "scenario": "three hits", "line": 4, "status": "undefined"}], "failing": []}
        """
      Then the rule reports are:
        """
        [{
          "id": "score-counts", "text": "A score counts the hits", "level": "proved", "operation": "score",
          "restated": "For any call to score, the rule's scenarios must pass.",
          "scenarios": [{"feature": "features/scoring.feature", "scenario": "three hits", "line": 4, "status": "undefined"}],
          "verdict": "failed"
        }]
        """

    Scenario: the build stopped before the gates
      When the build reports on these rules, and the gates did not run:
        """
        [
          {"rule": "coupon-caps", "tree": {"rule": "coupon-caps", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "min": 0, "max": 100}]}, "problems": [], "questions": []},
          {"rule": "score-counts", "problems": ["The reply has no json block."], "questions": []}
        ]
        """
      Then the rule reports are:
        """
        [
          {
            "id": "coupon-caps", "text": "A coupon takes at most the total", "level": "standard", "operation": "applyCoupon",
            "restated": "For any call to apply coupon where the percent is at least 0 and at most 100, the rule's scenarios must pass.",
            "scenarios": [], "verdict": "not-built"
          },
          {"id": "score-counts", "text": "A score counts the hits", "level": "proved", "scenarios": [], "verdict": "not-built"}
        ]
        """

    Scenario: a rule with no tree is not built, even when the gates ran
      When the build reports on these rules:
        """
        [{"rule": "score-counts", "problems": [], "questions": ["Which hits count?"]}]
        """
      And the gates found:
        """
        {"properties": [{"rule": "score-counts", "operation": "score", "status": "passed", "runs": 200}], "scenarios": [{"feature": "features/scoring.feature", "scenario": "three hits", "line": 4, "status": "passed"}], "failing": []}
        """
      Then the rule reports are:
        """
        [{
          "id": "score-counts", "text": "A score counts the hits", "level": "proved",
          "property": {"rule": "score-counts", "operation": "score", "status": "passed", "runs": 200},
          "scenarios": [{"feature": "features/scoring.feature", "scenario": "three hits", "line": 4, "status": "passed"}],
          "verdict": "not-built"
        }]
        """

  @id:rules-without-trees
  Rule: Each rule with no tree and no questions is an error rule-not-understood at the rule's location, "Rule ", its id, " could not be turned into a checkable claim: " and its problems joined by spaces; and when every rule has a tree, each of the shape's operations and functions, in the order of its callables, that no rule's tree names is an error, with no location, whose code is its kind and "-without-rule", and whose message is "Operation " or "Function ", its name, and " has no rule, so nothing says what it should do. Add a Rule: about it to a feature file."; the rules' problems come first

    Scenario: a rule the model could not read
      When these rules are checked before the logic is written:
        """
        [
          {"rule": "coupon-caps", "tree": {"rule": "coupon-caps", "operation": "applyCoupon", "assumes": []}, "problems": [], "questions": []},
          {"rule": "score-counts", "problems": ["The reply has no json block.", "The rule names no operation."], "questions": []}
        ]
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "rule-not-understood", "message": "Rule score-counts could not be turned into a checkable claim: The reply has no json block. The rule names no operation.", "location": {"file": "features/scoring.feature", "line": 2}}]
        """

    Scenario: a rule with a question is no problem, and no callable is reported while a tree is missing
      When these rules are checked before the logic is written:
        """
        [{"rule": "score-counts", "problems": [], "questions": ["Which hits count?"]}]
        """
      Then the problems are []

    Scenario: a function no rule is about
      When these rules are checked before the logic is written:
        """
        [{"rule": "coupon-caps", "tree": {"rule": "coupon-caps", "operation": "applyCoupon", "assumes": []}, "problems": [], "questions": []}]
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "function-without-rule", "message": "Function score has no rule, so nothing says what it should do. Add a Rule: about it to a feature file."}]
        """

    Scenario: an operation and a function no rule is about
      When these rules are checked before the logic is written: []
      Then the problems are:
        """
        [
          {"severity": "error", "code": "operation-without-rule", "message": "Operation applyCoupon has no rule, so nothing says what it should do. Add a Rule: about it to a feature file."},
          {"severity": "error", "code": "function-without-rule", "message": "Function score has no rule, so nothing says what it should do. Add a Rule: about it to a feature file."}
        ]
        """

  @id:empty-ranges
  Rule: For each rule whose tree names an operation or function, the first of the shape's callables with that name, take its tree as checked among all the trees, and for each field its assumptions are on together with their ref, or no ref, in the order they first come, the greatest of the mins and the least of the maxes of its assumptions on that field with that ref; when there is a min and a max and the greatest min is above the least max, and no problem was made yet for that field and ref of that operation, or for a function, of that rule, it is an error assumptions-leave-no-input at the rule's location; for an operation it names the rules, in the order they are given, whose trees name the operation and assume something on the field with that ref, a rule's tree being the first tree with its id, and its effect is "so ", the operation and " would refuse every request"; for a function it names the rule, and its effect is "so no check of the rule can draw an input"; and its message is "Rule " and the id, or "Rules " and the ids joined by ", ", then " assumes " or " assume ", the assumption on the field, with that ref when there is one, from that min to that max, described for the callable exactly as the description reads, ", which no input can be, ", the effect, and ". Read back each rule's assumptions, and fix its Assumes: lines."

    Scenario: two rules about an operation leave no percent between them
      When these rules and trees are checked for empty ranges:
        """
        {
          "rules": [{"id": "big-coupons", "line": 30}, {"id": "small-coupons", "line": 40}],
          "trees": [
            {"rule": "big-coupons", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "min": 50}]},
            {"rule": "small-coupons", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "max": 10}]}
          ]
        }
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "assumptions-leave-no-input", "message": "Rules big-coupons, small-coupons assume the percent is at least 50 and at most 10, which no input can be, so applyCoupon would refuse every request. Read back each rule's assumptions, and fix its Assumes: lines.", "location": {"file": "features/coupons.feature", "line": 30}}]
        """

    Scenario: a rule about a function leaves no input for its own check
      When these rules and trees are checked for empty ranges:
        """
        {
          "rules": [{"id": "few-hits", "line": 8}, {"id": "many-hits", "line": 9}],
          "trees": [
            {"rule": "few-hits", "operation": "score", "assumes": [{"on": "input.hitCount", "min": 5}, {"on": "input.hitCount", "max": 3}]},
            {"rule": "many-hits", "operation": "score", "assumes": [{"on": "input.hitCount", "min": 2, "max": 1}]}
          ]
        }
        """
      Then the problems are:
        """
        [
          {"severity": "error", "code": "assumptions-leave-no-input", "message": "Rule few-hits assumes the hit count is at least 5 and at most 3, which no input can be, so no check of the rule can draw an input. Read back each rule's assumptions, and fix its Assumes: lines.", "location": {"file": "features/coupons.feature", "line": 8}},
          {"severity": "error", "code": "assumptions-leave-no-input", "message": "Rule many-hits assumes the hit count is at least 2 and at most 1, which no input can be, so no check of the rule can draw an input. Read back each rule's assumptions, and fix its Assumes: lines.", "location": {"file": "features/coupons.feature", "line": 9}}
        ]
        """

    Scenario: two rules bound one input by another so that none is left
      When these rules and trees are checked for empty ranges:
        """
        {
          "rules": [{"id": "near-the-total", "line": 12}, {"id": "far-from-the-total", "line": 20}, {"id": "small-percent", "line": 30}],
          "trees": [
            {"rule": "near-the-total", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "ref": "input.cart.total", "max": 1}, {"on": "input.percent", "min": 2}]},
            {"rule": "far-from-the-total", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "ref": "input.cart.total", "min": 5}]},
            {"rule": "small-percent", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "max": 9}]}
          ]
        }
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "assumptions-leave-no-input", "message": "Rules near-the-total, far-from-the-total assume the percent is at least the cart's total before plus 5 and at most the cart's total before plus 1, which no input can be, so applyCoupon would refuse every request. Read back each rule's assumptions, and fix its Assumes: lines.", "location": {"file": "features/coupons.feature", "line": 12}}]
        """

    Scenario Outline: ranges that leave an input
      When these rules and trees are checked for empty ranges:
        """
        {"rules": [{"id": "a", "line": 1}], "trees": [{"rule": "a", "operation": "applyCoupon", "assumes": <assumes>}]}
        """
      Then the problems are []

      Examples:
        | assumes                                                               |
        | []                                                                    |
        | [{"on": "input.percent", "min": 10, "max": 10}]                       |
        | [{"on": "input.percent", "min": 50}, {"on": "input.percent", "min": 80}] |
        | [{"on": "input.percent", "max": 5}]                                   |
        | [{"on": "input.percent", "min": 50}, {"on": "input.percent", "ref": "input.cart.total", "max": 10}] |
        | [{"on": "input.percent", "ref": "input.cart.total", "min": 50}, {"on": "input.percent", "ref": "input.cart.total", "max": 50}] |

    Scenario: a tree that names nothing in the shape is passed over
      When these rules and trees are checked for empty ranges:
        """
        {"rules": [{"id": "a", "line": 1}, {"id": "b", "line": 2}], "trees": [{"rule": "a", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 5, "max": 1}]}]}
        """
      Then the problems are []

  @id:line-share
  Rule: The lines of a text are its parts between line feeds, and a line counts when it holds something other than white space; the template's lines are those of the files a template wrote and of each library text, and the model's lines are those of the files the model wrote

    Scenario: files of both origins and the library
      When the lines of these files are counted, with the library texts ["export const a = 1;\n\nexport const b = 2;\n", " \t\n"]:
        """
        [
          {"path": "src/main.ts", "content": "line one\n\n   \nline two", "origin": "template"},
          {"path": "src/logic/score.ts", "content": "return 1;\n", "origin": "model"},
          {"path": "src/index.ts", "content": "", "origin": "template"},
          {"path": "test/steps/a.steps.ts", "content": "a\nb\n\tc", "origin": "model"}
        ]
        """
      Then the template wrote 4 lines and the model 4
