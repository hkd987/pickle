Feature: Feature files
  Pickle reads the project's feature files into features and rules, with the problems found on the
  way: rules with no statement, rule ids used twice, scenarios that test no rule, and technology
  words. It also finds the rule a scenario run belongs to, so a failing run is blamed on the right
  logic.

  Parsed feature files, steps and scenarios, wordings, features, rules and problems are written as
  JSON. Unless a scenario says otherwise, there are no wordings, so each text is worded as itself,
  and there are no technology words and no subject words.

  @id:step-read
  Rule: A step is read as its keyword without the white space at either end, as JavaScript's trim removes it; its text, as Leadline's normalized wording of it; its line; and its doc string, exactly as given, when it has one

    Scenario Outline: reading a step
      Given these wordings:
        """
        [{"text": "a  cart", "normalized": "a cart", "slug": "-", "isRuleId": false, "assumes": []}]
        """
      When this step is read:
        """
        <step>
        """
      Then the step is:
        """
        <read>
        """

      Examples:
        | step                                                                          | read                                                                        |
        | {"keyword": "Given ", "text": "a  cart", "line": 3}                           | {"keyword": "Given", "text": "a cart", "line": 3}                           |
        | {"keyword": "* ", "text": "an open cart", "line": 4}                          | {"keyword": "*", "text": "an open cart", "line": 4}                         |
        | {"keyword": "\u00a0And\t", "text": "a  cart", "line": 5, "docString": "  x  "} | {"keyword": "And", "text": "a cart", "line": 5, "docString": "  x  "}      |
        | {"keyword": "Then ", "text": "", "line": 6, "docString": ""}                  | {"keyword": "Then", "text": "", "line": 6, "docString": ""}                 |

  @id:scenario-read
  Rule: A scenario is read as its name, as Leadline's normalized wording of it; its line; its steps, each read; and its examples, which are none when it has none; its tags are not kept

    Scenario: reading a scenario outline
      Given these wordings:
        """
        [{"text": "keeping  it", "normalized": "keeping it", "slug": "-", "isRuleId": false, "assumes": []}]
        """
      When this scenario is read:
        """
        {"name": "keeping  it", "line": 9, "tags": [{"name": "@slow", "line": 8}],
         "steps": [{"keyword": "Given ", "text": "<total>", "line": 10}, {"keyword": "Then ", "text": "keeping  it", "line": 11}],
         "examples": [{"header": ["total"], "rows": [["1"], ["2"]]}, {"header": [], "rows": []}]}
        """
      Then the scenario is:
        """
        {"name": "keeping it", "line": 9, "steps": [{"keyword": "Given", "text": "<total>", "line": 10}, {"keyword": "Then", "text": "keeping it", "line": 11}],
         "examples": [{"header": ["total"], "rows": [["1"], ["2"]]}, {"header": [], "rows": []}]}
        """

    Scenario: reading a scenario with no examples
      When this scenario is read:
        """
        {"name": "plain", "line": 3, "tags": [], "steps": []}
        """
      Then the scenario is:
        """
        {"name": "plain", "line": 3, "steps": [], "examples": []}
        """

  @id:spec-file-order
  Rule: Feature files are read in the order of their paths, as JavaScript compares text, code unit by code unit; files with the same path keep the order they were given in

    Scenario: reading feature files in the order of their paths
      When these feature files are read:
        """
        [{"file": "features/b.feature", "source": "1", "name": "B", "tags": [], "background": [], "rules": [], "scenarios": []},
         {"file": "features/a.feature", "source": "2", "name": "A", "tags": [], "background": [], "rules": [], "scenarios": []},
         {"file": "features/B.feature", "source": "3", "name": "Upper", "tags": [], "background": [], "rules": [], "scenarios": []},
         {"file": "features/a.feature", "source": "4", "name": "A again", "tags": [], "background": [], "rules": [], "scenarios": []},
         {"file": "features/a/z.feature", "source": "5", "name": "Nested", "tags": [], "background": [], "rules": [], "scenarios": []}]
        """
      Then the sources of the features read are ["3", "2", "4", "5", "1"]

  @id:spec-feature-read
  Rule: A feature file is read as its path; its name, as Leadline's normalized wording of it; its source, exactly; the rules kept from it; its scenarios outside a rule, each read; and its background steps, each read; the rules of the spec are the rules kept, feature file by feature file

    Scenario: reading a feature file
      Given these wordings:
        """
        [{"text": "Carts  and coupons", "normalized": "Carts and coupons", "slug": "-", "isRuleId": false, "assumes": []},
         {"text": "Totals are kept", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []},
         {"text": "Assumes: the total is positive", "normalized": "-", "slug": "-", "isRuleId": false, "assumes": ["the total is positive"]}]
        """
      When these feature files are read:
        """
        [{"file": "features/carts.feature", "source": "Feature: Carts  and coupons\n", "name": "Carts  and coupons", "tags": [{"name": "@slow", "line": 1}],
          "background": [{"keyword": "Given ", "text": "an  open cart", "line": 3}],
          "rules": [{"name": "Totals are kept", "line": 6, "tags": [{"name": "@pattern:total", "line": 5}], "description": "Assumes: the total is positive",
                     "scenarios": [{"name": "keeping", "line": 8, "tags": [], "steps": [{"keyword": "Then ", "text": "the total is kept", "line": 9}]}]}],
          "scenarios": [{"name": "loose", "line": 11, "tags": [], "steps": []}]}]
        """
      Then the features read are:
        """
        [{"file": "features/carts.feature", "name": "Carts and coupons", "source": "Feature: Carts  and coupons\n",
          "rules": [{"id": "totals-kept", "text": "Totals are kept", "assumes": ["the total is positive"], "pattern": "total", "level": "standard",
                     "scenarios": [{"name": "keeping", "line": 8, "steps": [{"keyword": "Then", "text": "the total is kept", "line": 9}], "examples": []}],
                     "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 6}}],
          "scenarios": [{"name": "loose", "line": 11, "steps": [], "examples": []}],
          "background": [{"keyword": "Given", "text": "an  open cart", "line": 3}]}]
        """
      And the rule ids read are ["totals-kept"]

    Scenario: reading no feature files
      When these feature files are read:
        """
        []
        """
      Then the features read are:
        """
        []
        """
      And the rule ids read are []
      And the problems are:
        """
        []
        """

  @id:spec-empty-rule
  Rule: Reading the spec, a Rule: line whose name Leadline normalizes to empty text is the error empty-rule, with the message "A Rule: line needs a statement.", at the rule's line; that rule is left out, and nothing else about it is checked

    Scenario: leaving out a rule with no statement
      Given these wordings:
        """
        [{"text": "   ", "normalized": "", "slug": "rule", "isRuleId": false, "assumes": []}]
        """
      When these feature files are read:
        """
        [{"file": "features/a.feature", "source": "", "name": "A", "tags": [{"name": "@proves:x", "line": 1}], "background": [],
          "rules": [{"name": "   ", "line": 3, "tags": [{"name": "@pattern:shiny", "line": 2}], "description": "", "scenarios": []},
                    {"name": "", "line": 5, "tags": [], "description": "", "scenarios": []},
                    {"name": "Kept", "line": 7, "tags": [], "description": "", "scenarios": [{"name": "s", "line": 8, "tags": [], "steps": []}]}],
          "scenarios": []}]
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "empty-rule", "message": "A Rule: line needs a statement.", "location": {"file": "features/a.feature", "line": 3}},
         {"severity": "error", "code": "empty-rule", "message": "A Rule: line needs a statement.", "location": {"file": "features/a.feature", "line": 5}},
         {"severity": "error", "code": "proves-tag", "message": "Rule \"Kept\" has a @proves tag. Leave it out: the compiler binds each rule to its code.", "location": {"file": "features/a.feature", "line": 7}}]
        """
      And the rule ids read are ["Kept"]

  @id:spec-duplicate-rule
  Rule: Reading the spec, a rule whose id is already the id of a rule kept, in its own feature file or an earlier one, is the error duplicate-rule, with the message "Rule id ", the id in double quotes, " is already used at ", the kept rule's file, a colon, the kept rule's line, and "; add an @id tag.", at the rule's location, after the rule's own problems; that rule is left out of its feature file and of the rules of the spec

    Scenario: leaving out a rule whose id is taken
      Given these wordings:
        """
        [{"text": "Totals are kept", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []},
         {"text": "Totals  are kept", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []},
         {"text": "totals-kept", "normalized": "totals-kept", "slug": "totals-kept", "isRuleId": true, "assumes": []}]
        """
      When these feature files are read:
        """
        [{"file": "features/b.feature", "source": "", "name": "B", "tags": [], "background": [],
          "rules": [{"name": "Totals  are kept", "line": 3, "tags": [], "description": "", "scenarios": []},
                    {"name": "Other", "line": 6, "tags": [{"name": "@id:totals-kept", "line": 5}], "description": "", "scenarios": [{"name": "s", "line": 7, "tags": [], "steps": []}]}],
          "scenarios": []},
         {"file": "features/a.feature", "source": "", "name": "A", "tags": [], "background": [],
          "rules": [{"name": "Totals are kept", "line": 4, "tags": [], "description": "", "scenarios": [{"name": "s", "line": 5, "tags": [], "steps": []}]}],
          "scenarios": []}]
        """
      Then the problems are:
        """
        [{"severity": "warning", "code": "no-scenario", "message": "Rule \"Totals are kept\" has no scenario, so no end-to-end test checks it.", "location": {"file": "features/b.feature", "line": 3}},
         {"severity": "error", "code": "duplicate-rule", "message": "Rule id \"totals-kept\" is already used at features/a.feature:4; add an @id tag.", "location": {"file": "features/b.feature", "line": 3}},
         {"severity": "error", "code": "duplicate-rule", "message": "Rule id \"totals-kept\" is already used at features/a.feature:4; add an @id tag.", "location": {"file": "features/b.feature", "line": 6}}]
        """
      And the rule ids read are ["totals-kept"]
      And the paths of the features read are ["features/a.feature", "features/b.feature"]
      And the numbers of rules of the features read are [1, 0]

    Scenario: leaving out a rule whose id is taken in the same file
      When these feature files are read:
        """
        [{"file": "features/a.feature", "source": "", "name": "A", "tags": [], "background": [],
          "rules": [{"name": "Same", "line": 3, "tags": [], "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]},
                    {"name": "Same", "line": 6, "tags": [], "description": "", "scenarios": [{"name": "s", "line": 7, "tags": [], "steps": []}]},
                    {"name": "Same", "line": 9, "tags": [], "description": "", "scenarios": [{"name": "s", "line": 10, "tags": [], "steps": []}]}],
          "scenarios": []}]
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "duplicate-rule", "message": "Rule id \"Same\" is already used at features/a.feature:3; add an @id tag.", "location": {"file": "features/a.feature", "line": 6}},
         {"severity": "error", "code": "duplicate-rule", "message": "Rule id \"Same\" is already used at features/a.feature:3; add an @id tag.", "location": {"file": "features/a.feature", "line": 9}}]
        """
      And the rule ids read are ["Same"]

  @id:spec-loose-scenario
  Rule: Reading the spec, each scenario outside a rule has the warning scenario-outside-rule, with the message "Scenario ", its name as read in double quotes, and " belongs to no Rule:, so it tests no rule.", at its line

    Scenario: warning about scenarios outside a rule
      Given these wordings:
        """
        [{"text": "a  loose one", "normalized": "a loose one", "slug": "-", "isRuleId": false, "assumes": []}]
        """
      When these feature files are read:
        """
        [{"file": "features/a.feature", "source": "", "name": "A", "tags": [], "background": [], "rules": [],
          "scenarios": [{"name": "a  loose one", "line": 3, "tags": [], "steps": []}, {"name": "", "line": 5, "tags": [], "steps": []}]}]
        """
      Then the problems are:
        """
        [{"severity": "warning", "code": "scenario-outside-rule", "message": "Scenario \"a loose one\" belongs to no Rule:, so it tests no rule.", "location": {"file": "features/a.feature", "line": 3}},
         {"severity": "warning", "code": "scenario-outside-rule", "message": "Scenario \"\" belongs to no Rule:, so it tests no rule.", "location": {"file": "features/a.feature", "line": 5}}]
        """

  @id:spec-technology
  Rule: Reading the spec, a feature file's name, at line 1, its background step texts, and the names and step texts of its scenarios outside a rule, as read, must not name a technology: each that has a technology word that is not a subject word is the error names-technology at its line, with the message: the word as the text writes it, in double quotes, then " names a technology. Describe what the business needs; the profile decides how."

    Scenario: refusing technology words outside the rules
      Given the technology words:
        """
        ["sql", "json", "api"]
        """
      And the subject words:
        """
        ["api"]
        """
      When these feature files are read:
        """
        [{"file": "features/a.feature", "source": "", "name": "Carts in SQL", "tags": [], "background": [{"keyword": "Given ", "text": "a json cart", "line": 3}, {"keyword": "And ", "text": "an api", "line": 4}],
          "rules": [],
          "scenarios": [{"name": "loose sql", "line": 6, "tags": [], "steps": [{"keyword": "Then ", "text": "the JSON is kept", "line": 7}]}]}]
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "names-technology", "message": "\"SQL\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/a.feature", "line": 1}},
         {"severity": "error", "code": "names-technology", "message": "\"json\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/a.feature", "line": 3}},
         {"severity": "warning", "code": "scenario-outside-rule", "message": "Scenario \"loose sql\" belongs to no Rule:, so it tests no rule.", "location": {"file": "features/a.feature", "line": 6}},
         {"severity": "error", "code": "names-technology", "message": "\"sql\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/a.feature", "line": 6}},
         {"severity": "error", "code": "names-technology", "message": "\"JSON\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/a.feature", "line": 7}}]
        """

  @id:spec-problem-order
  Rule: The problems of the spec come feature file by feature file, in the order read: first those of its name and its background steps; then, for each of its rules in order, the rule's own problems and then its empty-rule or duplicate-rule error; then, for each scenario outside a rule, its scenario-outside-rule warning followed by its names-technology errors

    Scenario: ordering the problems of the spec
      Given the technology words:
        """
        ["sql"]
        """
      When these feature files are read:
        """
        [{"file": "features/b.feature", "source": "", "name": "B", "tags": [], "background": [], "rules": [],
          "scenarios": [{"name": "sql", "line": 3, "tags": [], "steps": []}]},
         {"file": "features/a.feature", "source": "", "name": "sql", "tags": [], "background": [],
          "rules": [{"name": "R", "line": 3, "tags": [], "description": "", "scenarios": []}, {"name": "", "line": 5, "tags": [], "description": "", "scenarios": []}, {"name": "R", "line": 7, "tags": [], "description": "", "scenarios": []}],
          "scenarios": [{"name": "loose", "line": 9, "tags": [], "steps": [{"keyword": "Then ", "text": "sql", "line": 10}]}]}]
        """
      Then the problem codes are ["names-technology", "no-scenario", "empty-rule", "no-scenario", "duplicate-rule", "scenario-outside-rule", "names-technology", "scenario-outside-rule", "names-technology"]
      And the problem lines are [1, 3, 5, 7, 7, 9, 10, 3, 3]

  @id:scenario-run-rule
  Rule: The rule a scenario run belongs to is looked for in the first feature whose path is the run's feature, when both are compared without one leading "features/"; it is the first rule of that feature with a scenario at the run's line, and a run with no such feature, or no such rule in it, belongs to no rule

    Scenario Outline: finding the rule of a scenario run
      Given these features:
        """
        [{"file": "features/carts.feature", "name": "Carts", "source": "", "background": [], "scenarios": [{"name": "loose", "line": 20, "steps": [], "examples": []}],
          "rules": [{"id": "first", "text": "First", "assumes": [], "level": "standard", "scenarios": [{"name": "a", "line": 5, "steps": [], "examples": []}, {"name": "b", "line": 8, "steps": [], "examples": []}], "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 3}},
                    {"id": "second", "text": "Second", "assumes": [], "level": "standard", "scenarios": [{"name": "c", "line": 8, "steps": [], "examples": []}, {"name": "d", "line": 12, "steps": [], "examples": []}], "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 10}}]},
         {"file": "orders.feature", "name": "Orders", "source": "", "background": [], "scenarios": [],
          "rules": [{"id": "orders", "text": "Orders", "assumes": [], "level": "standard", "scenarios": [{"name": "e", "line": 4, "steps": [], "examples": []}], "feature": "orders.feature", "location": {"file": "orders.feature", "line": 2}}]},
         {"file": "features/carts.feature", "name": "Carts again", "source": "", "background": [], "scenarios": [],
          "rules": [{"id": "late", "text": "Late", "assumes": [], "level": "standard", "scenarios": [{"name": "f", "line": 30, "steps": [], "examples": []}], "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 29}}]}]
        """
      When the rule of a scenario run at line <line> of <file> is found
      Then the rules found are <ids>

      Examples:
        | file                              | line | ids          |
        | "features/carts.feature"          | 5    | ["first"]    |
        | "carts.feature"                   | 8    | ["first"]    |
        | "features/carts.feature"          | 12   | ["second"]   |
        | "features/carts.feature"          | 3    | []           |
        | "features/carts.feature"          | 20   | []           |
        | "features/carts.feature"          | 30   | []           |
        | "features/orders.feature"         | 4    | ["orders"]   |
        | "orders.feature"                  | 4    | ["orders"]   |
        | "features/features/orders.feature" | 4   | []           |
        | "Features/carts.feature"          | 5    | []           |
        | "./features/carts.feature"        | 5    | []           |
