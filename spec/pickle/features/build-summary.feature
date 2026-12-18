Feature: The build and the check in words
  After a build, pickle tells the person who ran it what happened: every problem and question, a
  line for each rule with its verdict, how pickle read it and what the prover found, what went back
  to the model, and what it cost. After a check, it tells them what it found and what the project holds.

  Reports, results and lists are written as JSON. A cost is a whole number of millionths of a
  dollar. A text that the examples show as lines ends each line, the last one too, with a line
  feed.

  @id:problem-line
  Rule: A problem line is the problem's severity, a colon and a space; then, when the problem has a location, the location's file, a colon, its line, a colon and a space; and then the problem's message

    Scenario: a problem with a location
      When this problem is put in a line:
        """
        {"severity": "error", "code": "e", "message": "an error with a place", "location": {"file": "features/discounts.feature", "line": 3}}
        """
      Then the line is "error: features/discounts.feature:3: an error with a place"

    Scenario: a problem with no location
      When this problem is put in a line:
        """
        {"severity": "warning", "code": "w", "message": "a warning without a place"}
        """
      Then the line is "warning: a warning without a place"

  @id:cost-text
  Rule: A cost text, of an amount in whole millionths of a dollar, is a dollar sign and the amount rounded to the nearest ten-thousandth of a dollar, a half rounding up, written as the whole dollars, a point and exactly four digits

    Scenario Outline: a cost in dollars
      When a cost of <millionths> millionths of a dollar is put in words
      Then the cost text is "<text>"

      Examples:
        | millionths | text     |
        | 0          | $0.0000  |
        | 65100      | $0.0651  |
        | 1234567    | $1.2346  |
        | 49         | $0.0000  |
        | 50         | $0.0001  |
        | 150        | $0.0002  |
        | 999950     | $1.0000  |
        | 12000000   | $12.0000 |

  @id:share-text
  Rule: A share text, of a count of template lines and a count of model lines, is the template lines' share of all the lines in tenths of a percent, rounded to the nearest tenth, a half rounding up, written as the whole percent, a point, one digit and a percent sign; with no lines at all, the share text is "100.0%"

    Scenario Outline: the template lines' share
      When <template> template lines and <model> model lines are put in words
      Then the share text is "<text>"

      Examples:
        | template | model | text   |
        | 953      | 47    | 95.3%  |
        | 0        | 0     | 100.0% |
        | 5        | 0     | 100.0% |
        | 0        | 5     | 0.0%   |
        | 1        | 2     | 33.3%  |
        | 2        | 1     | 66.7%  |
        | 1        | 3     | 25.0%  |
        | 1        | 1999  | 0.1%   |

  @id:unit-counts
  Rule: The unit counts of a list of unit reports are three parts, for the kinds rule-tree, logic and steps in that order, joined by a semicolon and a space; each part is "rule trees", "logic" or "steps", a space, the number of units of that kind, a space and, in parentheses, the numbers of those units that were reused, carried, generated, repaired and failed, written as "R reused, C carried, G generated, P repaired, F failed"

    Scenario: units of every kind
      When these unit reports are counted:
        """
        [
         {"kind": "rule-tree", "name": "never-negative", "status": "reused", "attempts": 0},
         {"kind": "logic", "name": "applyCoupon", "status": "repaired", "attempts": 2},
         {"kind": "steps", "name": "features/discounts.feature", "status": "failed", "attempts": 4},
         {"kind": "rule-tree", "name": "percent-off", "status": "generated", "attempts": 1},
         {"kind": "logic", "name": "percentOff", "status": "carried", "attempts": 0}
        ]
        """
      Then the unit counts are "rule trees 2 (1 reused, 0 carried, 1 generated, 0 repaired, 0 failed); logic 2 (0 reused, 1 carried, 0 generated, 1 repaired, 0 failed); steps 1 (0 reused, 0 carried, 0 generated, 0 repaired, 1 failed)"

    Scenario: no units
      When these unit reports are counted:
        """
        []
        """
      Then the unit counts are "rule trees 0 (0 reused, 0 carried, 0 generated, 0 repaired, 0 failed); logic 0 (0 reused, 0 carried, 0 generated, 0 repaired, 0 failed); steps 0 (0 reused, 0 carried, 0 generated, 0 repaired, 0 failed)"

  @id:rule-verdict-line
  Rule: The first of a rule report's lines is its verdict line: two spaces, a mark of four characters ("ok" and two spaces when the rule is verified, "FAIL" when it failed, "--" and two spaces when it was not built), a space and the rule's id; then " [@prove]" when its level is proved; then, when it has a property result, a comma, a space, "property ", the result's status, a space and, in parentheses, the result's runs and " runs"; then, when it has scenario results, a comma, a space, "scenarios ", how many of them passed, a slash and how many there are

    Scenario: a proved rule with a property and scenarios
      When this rule report is put in lines:
        """
        {"id": "never-negative", "text": "A discount never makes a total negative", "level": "proved", "operation": "applyCoupon",
         "property": {"rule": "never-negative", "operation": "applyCoupon", "status": "passed", "runs": 200},
         "scenarios": [
          {"feature": "features/discounts.feature", "scenario": "a", "line": 9, "status": "passed"},
          {"feature": "features/discounts.feature", "scenario": "b", "line": 12, "status": "failed"}
         ],
         "verdict": "failed"}
        """
      Then the lines are:
        """
        ["  FAIL never-negative [@prove], property passed (200 runs), scenarios 1/2"]
        """

    Scenario: a verified rule is marked ok
      When this rule report is put in lines:
        """
        {"id": "percent-off", "text": "Percent off", "level": "standard", "scenarios": [], "verdict": "verified"}
        """
      Then the lines are:
        """
        ["  ok   percent-off"]
        """

    Scenario: a failed rule is marked FAIL
      When this rule report is put in lines:
        """
        {"id": "percent-off", "text": "Percent off", "level": "standard", "scenarios": [], "verdict": "failed"}
        """
      Then the lines are:
        """
        ["  FAIL percent-off"]
        """

    Scenario: a rule that was not built is marked with two hyphens
      When this rule report is put in lines:
        """
        {"id": "percent-off", "text": "Percent off", "level": "standard", "scenarios": [], "verdict": "not-built"}
        """
      Then the lines are:
        """
        ["  --   percent-off"]
        """

    Scenario: a rule with scenarios and no property
      When this rule report is put in lines:
        """
        {"id": "greeting", "text": "A greeting names the visitor", "level": "standard", "scenarios": [
          {"feature": "features/greetings.feature", "scenario": "a", "line": 7, "status": "passed"},
          {"feature": "features/greetings.feature", "scenario": "b", "line": 11, "status": "passed"},
          {"feature": "features/greetings.feature", "scenario": "c", "line": 15, "status": "errored"}
         ], "verdict": "failed"}
        """
      Then the lines are:
        """
        ["  FAIL greeting, scenarios 2/3"]
        """

  @id:rule-read-as-line
  Rule: When a rule report has a restatement, its verdict line is followed by its read-as line: seven spaces, "read as: " and the restatement

    Scenario: a rule read back in words
      When this rule report is put in lines:
        """
        {"id": "never-negative", "text": "A discount never makes a total negative", "level": "standard", "operation": "applyCoupon",
         "restated": "For any call to apply coupon, the total after is at least 0.00.",
         "property": {"rule": "never-negative", "operation": "applyCoupon", "status": "failed", "runs": 37},
         "scenarios": [], "verdict": "failed"}
        """
      Then the lines are:
        """
        ["  FAIL never-negative, property failed (37 runs)", "       read as: For any call to apply coupon, the total after is at least 0.00."]
        """

  @id:rule-proof-line
  Rule: When a rule report has a proof, its last line is its proof line: seven spaces, "proof: ", the proof's outcome in words ("proved on the model", "proved on the code", "refuted" or "not proved"), a colon, a space and the proof's reason

    Scenario: a rule read back in words and proved on the model
      When this rule report is put in lines:
        """
        {"id": "never-negative", "text": "A discount never makes a total negative", "level": "proved", "operation": "applyCoupon",
         "restated": "For any call to apply coupon, the total after is at least 0.00.",
         "scenarios": [{"feature": "features/discounts.feature", "scenario": "a", "line": 9, "status": "passed"}], "verdict": "verified",
         "proof": {"rule": "never-negative", "outcome": "proved-on-model", "reason": "the proof in .leadline/evidence/applyCoupon/never-negative checks"},
         "assurance": "proved-on-model"}
        """
      Then the lines are:
        """
        ["  ok   never-negative [@prove], scenarios 1/1",
         "       read as: For any call to apply coupon, the total after is at least 0.00.",
         "       proof: proved on the model: the proof in .leadline/evidence/applyCoupon/never-negative checks"]
        """

    Scenario: a rule that was not proved
      When this rule report is put in lines:
        """
        {"id": "never-negative", "text": "A discount never makes a total negative", "level": "proved", "scenarios": [], "verdict": "verified",
         "proof": {"rule": "never-negative", "outcome": "not-proved", "reason": "no proof of it is committed"}, "assurance": "checked"}
        """
      Then the lines are:
        """
        ["  ok   never-negative [@prove]", "       proof: not proved: no proof of it is committed"]
        """

    Scenario: a refuted rule
      When this rule report is put in lines:
        """
        {"id": "never-negative", "text": "A discount never makes a total negative", "level": "proved", "scenarios": [], "verdict": "failed",
         "proof": {"rule": "never-negative", "outcome": "refuted", "reason": "a total of 0.01 with a percent of 101 gives -0.01"}}
        """
      Then the lines are:
        """
        ["  FAIL never-negative [@prove]", "       proof: refuted: a total of 0.01 with a percent of 101 gives -0.01"]
        """

    Scenario: a rule proved on the code
      When this rule report is put in lines:
        """
        {"id": "never-negative", "text": "A discount never makes a total negative", "level": "proved", "scenarios": [], "verdict": "verified",
         "proof": {"rule": "never-negative", "outcome": "proved-on-code", "reason": "proved on the code"}, "assurance": "proved-on-code"}
        """
      Then the lines are:
        """
        ["  ok   never-negative [@prove]", "       proof: proved on the code: proved on the code"]
        """

  @id:build-summary
  Rule: A build summary is lines, each ending in a line feed: a problem line for each problem; for each question, "question about rule ", its rule, a colon, a space and the question; when the report has rules, an empty line, then the service, a space and the version, then the lines of each rule; for each failure, two spaces, "failure: " and the failure; when the report has units, an empty line, then their unit counts, then "gate rounds ", the rounds, "; model calls ", the model calls, a space, the cost text of the cost in parentheses, "; template share " and the share text of the template lines and the model lines; and last "build verified" when the build is ok, otherwise "build failed"

    Scenario: a build with every part
      When this build report is put in words:
        """
        {"service": "cart-discounts", "version": "0.0.0+abc", "mode": "dev", "ok": false, "rounds": 2,
         "rules": [
          {"id": "never-negative", "text": "A discount never makes a total negative", "level": "proved", "operation": "applyCoupon",
           "restated": "For any call to apply coupon, the total after is at least 0.00.",
           "property": {"rule": "never-negative", "operation": "applyCoupon", "status": "passed", "runs": 200},
           "scenarios": [
            {"feature": "features/discounts.feature", "scenario": "a", "line": 9, "status": "passed"},
            {"feature": "features/discounts.feature", "scenario": "b", "line": 12, "status": "failed"}
           ],
           "verdict": "failed"},
          {"id": "percent-off", "text": "Percent off", "level": "standard", "scenarios": [], "verdict": "verified"}
         ],
         "units": [
          {"kind": "rule-tree", "name": "never-negative", "status": "reused", "attempts": 0},
          {"kind": "logic", "name": "applyCoupon", "status": "repaired", "attempts": 2},
          {"kind": "steps", "name": "features/discounts.feature", "status": "failed", "attempts": 4}
         ],
         "failures": ["steps features/discounts.feature: step undefined"],
         "questions": [{"rule": "percent-off", "question": "Is the total rounded down or to the nearest cent?"}],
         "problems": [
          {"severity": "warning", "code": "w", "message": "a warning without a place"},
          {"severity": "error", "code": "e", "message": "an error with a place", "location": {"file": "features/discounts.feature", "line": 3}}
         ],
         "modelCalls": 5, "costMicroUsd": 65100, "templateLines": 953, "modelLines": 47}
        """
      Then the summary is:
        """
        warning: a warning without a place
        error: features/discounts.feature:3: an error with a place
        question about rule percent-off: Is the total rounded down or to the nearest cent?

        cart-discounts 0.0.0+abc
          FAIL never-negative [@prove], property passed (200 runs), scenarios 1/2
               read as: For any call to apply coupon, the total after is at least 0.00.
          ok   percent-off
          failure: steps features/discounts.feature: step undefined

        rule trees 1 (1 reused, 0 carried, 0 generated, 0 repaired, 0 failed); logic 1 (0 reused, 0 carried, 0 generated, 1 repaired, 0 failed); steps 1 (0 reused, 0 carried, 0 generated, 0 repaired, 1 failed)
        gate rounds 2; model calls 5 ($0.0651); template share 95.3%
        build failed
        """

    Scenario: a build with nothing to say is one line
      When this build report is put in words:
        """
        {"service": "hello", "version": "", "mode": "release", "ok": true, "rounds": 0, "rules": [], "units": [], "failures": [], "questions": [], "problems": [], "modelCalls": 0, "costMicroUsd": 0, "templateLines": 0, "modelLines": 0}
        """
      Then the summary is:
        """
        build verified
        """

    Scenario: a build that stopped on a problem before any rule
      When this build report is put in words:
        """
        {"service": "hello", "version": "", "mode": "dev", "ok": false, "rounds": 0, "rules": [], "units": [], "failures": [], "questions": [],
         "problems": [{"severity": "error", "code": "no-shape", "message": "The shape file shape.yaml is missing.", "location": {"file": "shape.yaml", "line": 1}}],
         "modelCalls": 0, "costMicroUsd": 0, "templateLines": 0, "modelLines": 0}
        """
      Then the summary is:
        """
        error: shape.yaml:1: The shape file shape.yaml is missing.
        build failed
        """

    Scenario: a release build that reused everything
      When this build report is put in words:
        """
        {"service": "hello", "version": "0.0.0+50dbcdedec2b", "mode": "release", "ok": true, "rounds": 1,
         "rules": [{"id": "greeting", "text": "A greeting names the visitor", "level": "standard", "operation": "greet",
           "restated": "For any call to greet, the rule's scenarios must pass.",
           "property": {"rule": "greeting", "operation": "greet", "status": "passed", "runs": 200},
           "scenarios": [{"feature": "features/greetings.feature", "scenario": "a", "line": 7, "status": "passed"}], "verdict": "verified"}],
         "units": [
          {"kind": "rule-tree", "name": "greeting", "status": "reused", "attempts": 0},
          {"kind": "logic", "name": "greet", "status": "reused", "attempts": 0},
          {"kind": "steps", "name": "features/greetings.feature", "status": "reused", "attempts": 0}
         ],
         "failures": [], "questions": [], "problems": [], "modelCalls": 0, "costMicroUsd": 0, "templateLines": 1190, "modelLines": 29}
        """
      Then the summary is:
        """

        hello 0.0.0+50dbcdedec2b
          ok   greeting, property passed (200 runs), scenarios 1/1
               read as: For any call to greet, the rule's scenarios must pass.

        rule trees 1 (1 reused, 0 carried, 0 generated, 0 repaired, 0 failed); logic 1 (1 reused, 0 carried, 0 generated, 0 repaired, 0 failed); steps 1 (1 reused, 0 carried, 0 generated, 0 repaired, 0 failed)
        gate rounds 1; model calls 0 ($0.0000); template share 97.6%
        build verified
        """

  @id:check-summary
  Rule: A check summary is lines, each ending in a line feed: a problem line for each problem; when the check read the project, its name, a colon and a space, then the counts of its feature files, its rules, and its functions for a library or its operations for a service, separated by a comma and a space, each count a number, a space and the noun ("feature file", "rule", "function" or "operation"), with an "s" added unless the number is 1; and last "check passed" when the check read the project and none of the problems is an error, otherwise "check failed"

    Scenario: a library that was read
      When this check outcome is put in words:
        """
        {"problems": [], "project": {"name": "words", "kind": "library", "features": 1, "rules": 3, "callables": 2}}
        """
      Then the summary is:
        """
        words: 1 feature file, 3 rules, 2 functions
        check passed
        """

    Scenario: a service that was read, with a warning
      When this check outcome is put in words:
        """
        {"problems": [{"severity": "warning", "code": "folded-step", "message": "Step is folded.", "location": {"file": "features/a.feature", "line": 9}}],
         "project": {"name": "carts", "kind": "service", "features": 2, "rules": 1, "callables": 1}}
        """
      Then the summary is:
        """
        warning: features/a.feature:9: Step is folded.
        carts: 2 feature files, 1 rule, 1 operation
        check passed
        """

    Scenario: a project that was read, with an error
      When this check outcome is put in words:
        """
        {"problems": [{"severity": "error", "code": "cache-entry", "message": "The cache entry has no digest.", "location": {"file": ".pickle/cache/logic/ping.json", "line": 1}}],
         "project": {"name": "carts", "kind": "service", "features": 2, "rules": 1, "callables": 1}}
        """
      Then the summary is:
        """
        error: .pickle/cache/logic/ping.json:1: The cache entry has no digest.
        carts: 2 feature files, 1 rule, 1 operation
        check failed
        """

    Scenario: a project with nothing in it
      When this check outcome is put in words:
        """
        {"problems": [], "project": {"name": "empty", "kind": "service", "features": 0, "rules": 0, "callables": 0}}
        """
      Then the summary is:
        """
        empty: 0 feature files, 0 rules, 0 operations
        check passed
        """

    Scenario: a project that could not be read
      When this check outcome is put in words:
        """
        {"problems": [{"severity": "error", "code": "no-config", "message": "There is no pickle.json here.", "location": {"file": "pickle.json", "line": 1}}]}
        """
      Then the summary is:
        """
        error: pickle.json:1: There is no pickle.json here.
        check failed
        """
